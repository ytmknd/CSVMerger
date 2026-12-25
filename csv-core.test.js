// 実行: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./csv-core.js');

const table = (name, text, header = true) => C.toTable(name, C.parseCsv(text).rows, header);

test('引用符・改行・先頭ゼロ・空行・末尾の区切り', () => {
  assert.deepEqual(C.parseCsv('a,b\r\n"1,\n2","x""y"\r\n\r\n007,\n""\r3,').rows,
    [['a', 'b'], ['1,\n2', 'x"y'], ['007', ''], [''], ['3', '']]);
  assert.equal(C.parseCsv('a\n"b').unclosedQuote, true);
  assert.deepEqual(C.parseCsv('').rows, []);
});

test('書き出した内容を読み直すと元に戻る', () => {
  const rows = [['001', 'a,b'], ['"q"', 'x\r\ny'], [' s ', '']];
  assert.deepEqual(C.parseCsv(C.stringifyCsv(['h1', 'h2'], rows)).rows, [['h1', 'h2'], ...rows]);
  assert.deepEqual(C.parseCsv(C.stringifyCsv(['h'], [[''], ['a']])).rows, [['h'], [''], ['a']]);
});

test('区切り文字の判定', () => {
  assert.equal(C.detectDelimiter('a\tb\n1\t2'), '\t');
  assert.equal(C.detectDelimiter('a;b\n'), ';');
  assert.equal(C.detectDelimiter('"a;b",c\n'), ',');
  assert.equal(C.detectDelimiter('a\n1'), ',');
  assert.equal(C.detectDelimiter('a\tb\tc,d\n'), '\t');
});

test('文字コードの判定とShift_JISの往復', () => {
  const text = '氏名,①髙﨑～Ⅰⅰ,ｱ,表\r\n';
  const { bytes, unmappable } = C.encodeShiftJis(text);
  assert.equal(unmappable.size, 0);
  assert.equal(C.detectEncoding(bytes), 'shift_jis');
  assert.equal(C.decode(bytes, 'shift_jis'), text);
  assert.deepEqual([...C.encodeShiftJis('髙').bytes], [0xfb, 0xfc]);
  assert.deepEqual([...C.encodeShiftJis('①').bytes], [0x87, 0x40]);
  assert.equal(C.decode(C.encodeShiftJis('〜').bytes, 'shift_jis'), '～');
  const utf8 = C.encodeUtf8Bom(text);
  assert.equal(C.detectEncoding(utf8), 'utf-8');
  assert.equal(C.decode(utf8, 'utf-8'), text);
});

test('Shift_JISにない文字は件数を知らせる', () => {
  const r = C.encodeShiftJis('a😀𠮷😀');
  assert.deepEqual([...r.unmappable], [['😀', 2], ['𠮷', 1]]);
  assert.equal(C.decode(r.bytes, 'shift_jis'), 'a〓〓〓');
});

test('列数の不ぞろいを補い、データを捨てない', () => {
  const t = table('a', 'x,y\n1\n1,2,3\n1,2,,\n');
  assert.deepEqual(t.headers, ['x', 'y', '列3']);
  assert.deepEqual(t.rows, [['1', '', ''], ['1', '2', '3'], ['1', '2', '']]);
  assert.equal(t.warnings.length, 2);
});

test('縦結合: 列順の違い・片方だけの列・元ファイル名', () => {
  const r = C.appendTables([table('a.csv', 'id,name\n01,A'), table('b.csv', 'name,id,age\nB,02,9')], { addSource: true });
  assert.deepEqual(r.headers, ['id', 'name', 'age', '元ファイル名']);
  assert.deepEqual(r.rows, [['01', 'A', '', 'a.csv'], ['02', 'B', '9', 'b.csv']]);
});

test('縦結合: 同名の列が重複していても両方残る', () => {
  const r = C.appendTables([table('a', 'n,n\n1,2'), table('b', 'n,n\n3,4')]);
  assert.deepEqual(r.headers, ['n', 'n']);
  assert.deepEqual(r.rows, [['1', '2'], ['3', '4']]);
});

test('縦結合: 重複行の削除と見出しなし', () => {
  const r = C.appendTables([table('a', '1,2\n1,2', false), table('b', '1,2\n5,6,7', false)], { dedupe: true });
  assert.deepEqual(r.rows, [['1', '2', ''], ['5', '6', '7']]);
});

test('キー結合: 3ファイル、結合方法ごとの行', () => {
  const ts = [table('a.csv', 'id,name\n1,A\n2,B'), table('b.csv', 'math,no\n90,2\n70,3'), table('c.csv', 'id,name\n3,C\n2,Z')];
  const run = (type) => C.joinTables(ts, [0, 1, 0], { type });
  assert.deepEqual(run('left').headers, ['id', 'name', 'math', 'name_c']);
  assert.deepEqual(run('inner').rows, [['2', 'B', '90', 'Z']]);
  assert.deepEqual(run('left').rows, [['1', 'A', '', ''], ['2', 'B', '90', 'Z']]);
  assert.deepEqual(run('full').rows, [['1', 'A', '', ''], ['2', 'B', '90', 'Z'], ['3', '', '70', 'C']]);
});

test('キー結合: 重複キーは全組み合わせ、空キーは一致させない', () => {
  const ts = [table('a', 'id,x\n1,a\n1,b\n,e'), table('b', 'id,y\n1,p\n 1,q\n,r')];
  assert.deepEqual(C.joinTables(ts, [0, 0], { type: 'full' }).rows,
    [['1', 'a', 'p'], ['1', 'a', 'q'], ['1', 'b', 'p'], ['1', 'b', 'q'], ['', 'e', ''], ['', '', 'r']]);
  assert.equal(C.joinTables(ts, [0, 0], { type: 'inner', trimKeys: false }).rows.length, 2);
});

test('20万行を結合できる', () => {
  const big = { name: 'big', headers: ['id', 'v'], rows: Array.from({ length: 200000 }, (_, i) => [String(i), 'v']) };
  assert.equal(C.appendTables([big, big], { dedupe: true }).rows.length, 200000);
  assert.equal(C.joinTables([big, big], [0, 0]).rows.length, 200000);
});
