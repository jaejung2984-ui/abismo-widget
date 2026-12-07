// 아비즈모 노션 연결. AI를 쓰지 않는 단순 읽기 · 쓰기만 해요.
const NOTION_VERSION = '2022-06-28';

// 원본 데이터베이스 ID (노션 루트 페이지의 링크된 뷰가 아니라 원본)
const DB = {
  todo: '4d3ecb9a47f14aceb8165c17df823161',     // 할 일
  meeting: 'ab633a8ef9584e88861e9b741ac1b3ba',  // 회의
  board: '42aefa8a42de80be92c2d8c329c4dc35',    // 게시판 > 게시글
  track: '9348741b3c144c92a6ca516d19de21b9',    // 업무 트랙
  worklog: '42fefa8a42de81139fe6e15af6ef6ca9',  // 기록 > 작업 기록 (업무 시작 · 종료)
};

const MEMBERS = ['최재정', '한승우', '남민지', '장민준', '정재윤', '최우아'];

// ---------- 속성 읽기 ----------
const plain = (rich) => (rich || []).map((r) => r.plain_text).join('');
const titleOf = (p, key) => plain(p.properties?.[key]?.title);
const selectOf = (p, key) => p.properties?.[key]?.select?.name || null;
const statusOf = (p, key) => p.properties?.[key]?.status?.name || null;
const multiOf = (p, key) => (p.properties?.[key]?.multi_select || []).map((o) => o.name);
const dateOf = (p, key) => p.properties?.[key]?.date?.start || null;
const checkOf = (p, key) => !!p.properties?.[key]?.checkbox;
const relOf = (p, key) => (p.properties?.[key]?.relation || []).map((r) => r.id.replace(/-/g, ''));
const formulaDate = (p, key) => p.properties?.[key]?.formula?.date?.start || null;
const personOf = (p, key) => p.properties?.[key]?.created_by?.name || null;
const cleanId = (id) => (id || '').replace(/-/g, '');

function normTodo(p) {
  return {
    id: cleanId(p.id),
    url: p.url,
    title: titleOf(p, '할 일') || '(제목 없음)',
    members: multiOf(p, '담당'),
    done: checkOf(p, '완료'),
    target: dateOf(p, '목표일'),
    due: formulaDate(p, '기한') || dateOf(p, '목표일'),
    meetings: relOf(p, '출처 회의'),
    tracks: relOf(p, '관련 트랙'),
    edited: p.last_edited_time,
  };
}

function normMeeting(p) {
  return {
    id: cleanId(p.id),
    url: p.url,
    title: titleOf(p, '회의') || '회의',
    date: dateOf(p, '날짜'),
    kind: selectOf(p, '종류'),
    mode: selectOf(p, '진행 방식'),
    todos: relOf(p, '다음 회의까지 할 일'),
  };
}

function normPost(p) {
  return {
    id: cleanId(p.id),
    url: p.url,
    title: titleOf(p, '이름') || '(제목 없음)',
    type: selectOf(p, '유형'),
    fields: multiOf(p, '분야'),
    status: statusOf(p, '상태'),
    importance: selectOf(p, '중요도'),
    author: personOf(p, '건의자'),
    created: p.created_time,
  };
}

function normTrack(p) {
  return { id: cleanId(p.id), title: titleOf(p, '이름') || '(이름 없음)', status: selectOf(p, '상태'), part: selectOf(p, '파트') };
}

function normLog(p) {
  return {
    id: cleanId(p.id),
    member: selectOf(p, '멤버'),
    start: dateOf(p, '시작'),
    end: dateOf(p, '종료'),
    minutes: p.properties?.['시간(분)']?.number || 0,
  };
}

// 이번 주 월요일 0시
function weekStart(now = new Date()) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

// 회의록 본문에서 '결정한 것' 아래 목록만 뽑기
function extractDecisions(blocks) {
  const isHeading = (b) => /^heading_[123]$/.test(b.type);
  const textOf = (b) => plain(b[b.type]?.rich_text);
  const out = [];
  let inside = false;
  for (const b of blocks) {
    if (isHeading(b)) {
      if (inside) break;
      if (textOf(b).includes('결정')) inside = true;
      continue;
    }
    if (inside) {
      const t = textOf(b).trim();
      if (t) out.push(t);
    }
  }
  return out;
}

class Notion {
  constructor(token) { this.token = token; }

  async req(path, method = 'GET', body) {
    const res = await fetch('https://api.notion.com/v1' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + this.token,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = json.message || ('노션 응답 오류 ' + res.status);
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return json;
  }

  async queryAll(db, body = {}) {
    let results = [];
    let cursor;
    do {
      const j = await this.req(`/databases/${db}/query`, 'POST', { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
      results = results.concat(j.results);
      cursor = j.has_more ? j.next_cursor : null;
    } while (cursor);
    return results;
  }

  async loadAll() {
    const [todos, meetings, posts, tracks] = await Promise.all([
      this.queryAll(DB.todo),
      this.queryAll(DB.meeting, { sorts: [{ property: '날짜', direction: 'ascending' }] }),
      this.queryAll(DB.board, {
        filter: { and: [
          { property: '상태', status: { does_not_equal: '완료' } },
          { property: '상태', status: { does_not_equal: '보류' } },
        ] },
        sorts: [{ timestamp: 'created_time', direction: 'descending' }],
      }),
      this.queryAll(DB.track),
    ]);
    // 작업 기록: 이번 주 + 12시간 안에 시작해 아직 안 끝난 것 (일요일 밤에 시작한 경우)
    const since = new Date(Math.min(weekStart().getTime(), Date.now() - 12 * 3600000));
    const logs = await this.queryAll(DB.worklog, { filter: { property: '시작', date: { on_or_after: since.toISOString() } } }).catch(() => null);
    return {
      todos: todos.map(normTodo),
      meetings: meetings.map(normMeeting).filter((m) => m.date),
      posts: posts.map(normPost),
      tracks: tracks.map(normTrack),
      logs: logs ? logs.map(normLog) : null,
      loadedAt: new Date().toISOString(),
    };
  }

  async meetingDecisions(pageId) {
    let blocks = [];
    let cursor;
    do {
      const j = await this.req(`/blocks/${pageId}/children?page_size=100${cursor ? '&start_cursor=' + cursor : ''}`);
      blocks = blocks.concat(j.results);
      cursor = j.has_more ? j.next_cursor : null;
    } while (cursor);
    return extractDecisions(blocks);
  }

  async setDone(todoId, done) {
    await this.req(`/pages/${todoId}`, 'PATCH', { properties: { '완료': { checkbox: !!done } } });
  }

  async createTodo({ title, member, due, meetingId, trackId }) {
    const properties = {
      '할 일': { title: [{ text: { content: title } }] },
      '담당': { multi_select: [{ name: member }] },
    };
    if (due) properties['목표일'] = { date: { start: due } };
    if (meetingId) properties['출처 회의'] = { relation: [{ id: meetingId }] };
    if (trackId) properties['관련 트랙'] = { relation: [{ id: trackId }] };
    const page = await this.req('/pages', 'POST', { parent: { database_id: DB.todo }, properties });
    return normTodo(page);
  }

  // 업무 시작: 종료 칸이 빈 줄을 만들어 '업무 중'으로 보이게
  async startLog(member, start) {
    const d = new Date(start);
    const page = await this.req('/pages', 'POST', { parent: { database_id: DB.worklog }, properties: {
      '기록': { title: [{ text: { content: `${member} ${d.getMonth() + 1}/${d.getDate()}` } }] },
      '멤버': { select: { name: member } },
      '시작': { date: { start: d.toISOString() } },
    } });
    return cleanId(page.id);
  }

  async endLog(id, end, minutes) {
    await this.req(`/pages/${id}`, 'PATCH', { properties: {
      '종료': { date: { start: new Date(end).toISOString() } },
      '시간(분)': { number: minutes },
    } });
  }
}

module.exports = { Notion, MEMBERS, DB, normTodo, normMeeting, normPost, normTrack, normLog, weekStart, extractDecisions };
