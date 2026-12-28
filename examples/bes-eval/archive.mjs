import { DatabaseSync } from 'node:sqlite';
import { readFileSync, openSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

export function archive(dir) {
  const raw = readFileSync(path.join(dir, 'result.data'));
  const value = JSON.parse(raw.toString('utf8'));
  const file = path.join(dir, 'records.sqlite');
  closeSync(openSync(file, 'wx', 0o600));
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA foreign_keys=ON; BEGIN;
 CREATE TABLE trial(sha256 TEXT PRIMARY KEY,status TEXT,reason TEXT,issues TEXT);
 CREATE TABLE images(id INTEGER PRIMARY KEY,kind TEXT,sha256 TEXT,png BLOB);
 CREATE TABLE addresses(id INTEGER PRIMARY KEY,image INTEGER REFERENCES images,content TEXT);
 CREATE TABLE profile(id INTEGER PRIMARY KEY,image INTEGER REFERENCES images,content TEXT);
 CREATE TABLE pages(id INTEGER PRIMARY KEY,year INTEGER,number INTEGER,image INTEGER REFERENCES images, UNIQUE(year,number));
 CREATE TABLE orders(id INTEGER PRIMARY KEY,page INTEGER REFERENCES pages,ordinal INTEGER,external_id TEXT,content TEXT);
 CREATE TABLE details(order_id INTEGER PRIMARY KEY REFERENCES orders,status TEXT,image INTEGER REFERENCES images,content TEXT);`);
    const hash = (b) => createHash('sha256').update(b).digest('hex');
    db.prepare('INSERT INTO trial VALUES(?,?,?,?)').run(
      hash(raw),
      value.status,
      value.reason ?? null,
      JSON.stringify(value.issues),
    );
    let missingImages = 0,
      gaps = 0;
    function image(kind, data) {
      if (!data) {
        missingImages++;
        return null;
      }
      const bytes = Buffer.from(data, 'base64');
      if (
        bytes.length < 33 ||
        bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
        bytes.subarray(-8).toString('hex') !== '49454e44ae426082'
      )
        throw Error('Invalid PNG');
      return db
        .prepare('INSERT INTO images(kind,sha256,png) VALUES(?,?,?)')
        .run(kind, hash(bytes), bytes).lastInsertRowid;
    }
    for (const kind of ['addresses', 'profile']) {
      const section = value[kind];
      if (!section || (!section.items.length && (kind === 'profile' || !section.empty))) {
        gaps++;
        continue;
      }
      const ref = image(kind, section.pngBase64);
      for (const item of section.items)
        db.prepare('INSERT INTO ' + kind + '(image,content) VALUES(?,?)').run(
          ref,
          JSON.stringify(item),
        );
    }
    if (!value.years.length) gaps++;
    for (const group of value.years) {
      if (!group.listComplete || !group.pages.length) gaps++;
      for (const [index, page] of group.pages.entries()) {
        if (page.page !== index + 1) gaps++;
        const p = db
          .prepare('INSERT INTO pages(year,number,image) VALUES(?,?,?)')
          .run(group.year, page.page, image('list', page.pngBase64)).lastInsertRowid;
        for (const [i, { detail, ...item }] of page.orders.entries()) {
          const o = db
            .prepare('INSERT INTO orders(page,ordinal,external_id,content) VALUES(?,?,?,?)')
            .run(p, i + 1, item.id, JSON.stringify(item)).lastInsertRowid;
          const { status, pngBase64, ...body } = detail;
          if (
            !['app-only', 'collected'].includes(status) ||
            !item.id ||
            (status === 'collected' && !body.text)
          )
            gaps++;
          db.prepare('INSERT INTO details VALUES(?,?,?,?)').run(
            o,
            status,
            status === 'collected' ? image('detail', pngBase64) : null,
            JSON.stringify(body),
          );
        }
      }
    }
    db.exec('COMMIT');
    if (
      db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()
    )
      throw Error('Database integrity');
    const counts = db
      .prepare(
        `SELECT (SELECT count(*) FROM addresses) addresses,(SELECT count(*) FROM profile) profile,(SELECT count(*) FROM pages) pages,(SELECT count(*) FROM orders) orders,(SELECT count(external_id)-count(distinct external_id) FROM orders) duplicates,(SELECT count(*) FROM details WHERE status='collected') collected,(SELECT count(*) FROM details WHERE status='app-only') skipped,(SELECT count(*) FROM images) images`,
      )
      .get();
    return {
      ...counts,
      gaps,
      missingImages,
      issues: value.issues.length,
      complete:
        value.status === 'complete' &&
        !value.issues.length &&
        !gaps &&
        !missingImages &&
        !counts.duplicates,
    };
  } finally {
    db.close();
  }
}
if (import.meta.main) console.log(JSON.stringify(archive(process.argv[2])));
