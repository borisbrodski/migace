// native-copy-rows.mjs — one copy in MigQL and as a native part, beside a table that nobody touches and whose rows in the baseline are few. Needs MIG.
import * as fs from 'node:fs'; import * as path from 'node:path';
import { Project } from '../stories/book.mjs';
const old = `create table book (id bigint primary key, title varchar(50) not null, publisher_id bigint);\ncreate table untouched (id bigint primary key, note varchar(50));\n`;
const neu = old + `create table book_publisher (book_id bigint primary key, publisher_id bigint not null);\n`;
const copy = 'insert into book_publisher (book_id, publisher_id) select id, publisher_id from book where publisher_id is not null';
const ways = { 'no copy': null, 'copy in MigQL': `      do: ${copy}\n`, 'copy as native part': `      native:\n        postgresql: ${copy} for key share\n`, 'copy as native part without the lock': `      native:\n        postgresql: ${copy}\n` };
for (const [name, body] of Object.entries(ways)) { const p = new Project('bookshop'); try {
  p.schema(old); p.mig('baseline', '1.0.0', '--no-llm'); p.release('1.0.0', { prove: false });
  const file = path.join(p.home, 'baselines/1.0.0/1.0.0.sql'), text = fs.readFileSync(file, 'utf8'); const lines = text.split('\n'); let kept = 0; fs.writeFileSync(file, lines.filter(l => !/^INSERT INTO public\.untouched /.test(l) || kept++ < 1).join('\n'));
  p.schema(neu); p.mig('make', '--batch', '--no-llm');
  if (body) { const dir = path.join(p.home, 'migrations'), f = fs.readdirSync(dir).filter(x => /book-publisher|book_publisher/.test(x)).pop(); const fp = path.join(dir, f); fs.writeFileSync(fp, fs.readFileSync(fp, 'utf8').replace(/\ntestdata:/, `\n  - copy-the-publishers:\n      doc: The publisher of a book moves to a table of its own.\n${body}\ntestdata:`)); }
  const t = p.mig('test'); console.log(`${name}: ${t.code ? 'RED' : 'proven'} ${(t.out.match(/✗.*/g) ?? []).join(' | ').slice(0, 400)}`);
} catch (e) { console.log(name, 'play failed:', e.message.slice(0, 300)); } finally { p.done(); } }
