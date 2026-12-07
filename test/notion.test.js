// 노션 응답 모양을 흉내 낸 데이터로 변환 로직 확인 (실제 노션 호출 없음)
const assert = require('assert');
const { normTodo, normMeeting, normPost, extractDecisions, Notion } = require('../src/notion');
const rt = (t) => [{ plain_text: t }];

const todo = normTodo({ id: 'aaaa-bbbb', url: 'https://notion.so/x', last_edited_time: '2026-12-01T00:00:00Z', properties: {
  '할 일': { title: rt('HUD 시안 2세트') }, '담당': { multi_select: [{ name: '최재정' }] }, '완료': { checkbox: false },
  '목표일': { date: null }, '기한': { formula: { date: { start: '2026-11-21' } } }, '출처 회의': { relation: [{ id: 'm-1' }] }, '관련 트랙': { relation: [] } } });
assert.equal(todo.title, 'HUD 시안 2세트'); assert.equal(todo.due, '2026-11-21'); assert.deepEqual(todo.meetings, ['m1']); assert.equal(todo.id, 'aaaabbbb');

const m = normMeeting({ id: 'm-1', url: 'u', properties: { '회의': { title: rt('메인회의') }, '날짜': { date: { start: '2026-11-08T21:30:00+09:00' } }, '종류': { select: { name: '메인회의' } }, '진행 방식': { select: { name: '비대면' } }, '다음 회의까지 할 일': { relation: [{ id: 'aaaa-bbbb' }] } } });
assert.equal(m.kind, '메인회의'); assert.deepEqual(m.todos, ['aaaabbbb']);

const p = normPost({ id: 'p', url: 'u', created_time: '2026-12-01T00:00:00Z', properties: { '이름': { title: rt('글') }, '유형': { select: { name: '논의사항' } }, '분야': { multi_select: [{ name: 'UI' }] }, '상태': { status: { name: '진행 중' } }, '중요도': { select: { name: '높음' } }, '건의자': { created_by: { name: '최재정' } } } });
assert.equal(p.type, '논의사항'); assert.equal(p.author, '최재정'); assert.equal(p.status, '진행 중');

const blocks = [
  { type: 'heading_2', heading_2: { rich_text: rt('안건') } },
  { type: 'bulleted_list_item', bulleted_list_item: { rich_text: rt('안건 1') } },
  { type: 'heading_2', heading_2: { rich_text: rt('결정한 것') } },
  { type: 'bulleted_list_item', bulleted_list_item: { rich_text: rt('대화창: 말풍선 유지') } },
  { type: 'bulleted_list_item', bulleted_list_item: { rich_text: rt('다음 회의: 11/21') } },
  { type: 'heading_2', heading_2: { rich_text: rt('기타') } },
  { type: 'paragraph', paragraph: { rich_text: rt('무시') } },
];
assert.deepEqual(extractDecisions(blocks), ['대화창: 말풍선 유지', '다음 회의: 11/21']);

// 쓰기 요청 모양 확인 (fetch 흉내)
(async () => {
  const calls = [];
  global.fetch = async (url, opt) => { calls.push({ url, opt }); return { ok: true, json: async () => ({ id: 'new-id', url: 'u', last_edited_time: '', properties: {} }) }; };
  const n = new Notion('secret');
  await n.setDone('abc', true);
  assert.ok(calls[0].url.endsWith('/pages/abc')); assert.equal(calls[0].opt.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].opt.body), { properties: { '완료': { checkbox: true } } });
  await n.createTodo({ title: '새 일', member: '최재정', due: '2026-12-12', meetingId: 'm1', trackId: null });
  const body = JSON.parse(calls[1].opt.body);
  assert.equal(body.parent.database_id, '4d3ecb9a47f14aceb8165c17df823161');
  assert.equal(body.properties['담당'].multi_select[0].name, '최재정');
  assert.equal(body.properties['목표일'].date.start, '2026-12-12');
  assert.ok(!body.properties['관련 트랙']);
  assert.equal(calls[1].opt.headers['Notion-Version'], '2022-06-28');
  console.log('모든 테스트 통과');
})();
