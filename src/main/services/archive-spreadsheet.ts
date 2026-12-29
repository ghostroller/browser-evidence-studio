import { crc32, deflateRawSync } from 'node:zlib';
import { ensure } from '@/shared/errors';

export type Sheet = Iterable<readonly string[]>;

/** CSV has no cell types. Quote every field and neutralize formulas even after leading whitespace. */
export function csvLine(row: readonly string[]) {
  return (
    row
      .map((value) => {
        const unsafe = /^[\s\p{Cf}\p{Cc}]*[=+\-@＝＋－＠]|^[\t\n\r]/u.test(value);
        return '"' + (unsafe ? "'" : '') + value.replaceAll('"', '""') + '"';
      })
      .join(',') + '\r\n'
  );
}

// Only fixed, internal paths are passed here. Conventional ZIP32 with bounded worksheet sizes.
function zip(files: Record<string, string>) {
  const parts: Buffer[] = [],
    directory: Buffer[] = [];
  let offset = 0;
  for (const [name, xml] of Object.entries(files)) {
    const filename = Buffer.from(name);
    const content = Buffer.from(xml);
    const compressed = deflateRawSync(content);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(crc32(content), 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(content.length, 22);
    header.writeUInt16LE(filename.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    header.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    parts.push(header, filename, compressed);
    directory.push(entry, filename);
    offset += header.length + filename.length + compressed.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, index, end]);
}

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
function escapeCell(value: string) {
  ensure(value.length <= 32767, '单元格超过 Excel 32767 字符上限，请导出 JSON 或 SQLite。');
  return value
    .replace(/_x[0-9a-f]{4}_/gi, (token) => '_x005F_' + token.slice(1))
    .replace(
      /(?![\t\n])[\p{Cc}\p{Cs}\ufffe\uffff]/gu,
      (char) => '_x' + char.charCodeAt(0).toString(16).padStart(4, '0') + '_',
    )
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function sheetXml(sheet: Sheet) {
  const xml = [
    `<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultColWidth="20" defaultRowHeight="18"/><sheetData>`,
  ];
  let count = 0,
    size = 0;
  for (const row of sheet) {
    ensure(
      ++count <= 1048576 && row.length <= 16384,
      '超过 Excel 行列上限，请导出 JSON 或 SQLite。',
    );
    // Inline strings are text even when a value starts with "=". Never generate formula elements.
    const line =
      '<row r="' +
      count +
      '">' +
      row
        .map(
          (value) =>
            '<c t="inlineStr"><is><t xml:space="preserve">' + escapeCell(value) + '</t></is></c>',
        )
        .join('') +
      '</row>';
    size += Buffer.byteLength(line);
    ensure(size <= 32 * 1024 * 1024, 'Excel 工作表超过 32 MiB，请导出 CSV、JSON 或 SQLite。');
    xml.push(line);
  }
  return xml.join('') + '</sheetData></worksheet>';
}

export function workbook(data: Sheet, exceptions: Sheet) {
  return zip({
    '[Content_Types].xml': `<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${mime}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${mime}.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${mime}.worksheet+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="业务记录" sheetId="1" r:id="rId1"/><sheet name="异常清单" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': sheetXml(data),
    'xl/worksheets/sheet2.xml': sheetXml(exceptions),
  });
}
