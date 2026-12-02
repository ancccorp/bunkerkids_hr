// 브라우저 전용: 의존성 없이 .xlsx(첫 시트들)와 .csv 를 2차원 배열로 읽는다.
// .xlsx 는 zip 안의 XML 이므로 DecompressionStream("deflate-raw") 과 DOMParser 로 푼다.
// 수식·서식은 무시하고 셀에 저장된 값만 읽는다. 날짜는 엑셀 일련번호(숫자)로 남는다 → recruiting.toYMD 로 변환.

export type Sheet = { name: string; rows: (string | number)[][] };

export async function readSpreadsheet(file: File): Promise<Sheet[]> {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (/\.csv$/i.test(file.name) || /\.txt$/i.test(file.name)) return [{ name: "CSV", rows: parseCsv(decodeText(buf)) }];
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error("읽을 수 없는 파일이에요. 엑셀에서 .xlsx(통합 문서) 또는 .csv로 저장해 올려 주세요.");
  }
  return readXlsx(buf);
}

function decodeText(buf: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("euc-kr").decode(buf); // 한글 윈도우 엑셀의 CSV (CP949)
  }
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(cell), (cell = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell), rows.push(row), (row = []), (cell = "");
    } else cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim()));
}

// ── zip ──────────────────────────────────────────────

async function unzip(buf: Uint8Array, wanted: (name: string) => boolean) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("엑셀 파일 구조를 읽지 못했어요.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const utf8 = new TextDecoder();
  const out = new Map<string, string>();
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const skip = nameLen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = utf8.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + skip;
    if (!wanted(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = buf.slice(start, start + compSize);
    if (method === 0) out.set(name, utf8.decode(data));
    else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      out.set(name, utf8.decode(await new Response(stream).arrayBuffer()));
    }
  }
  return out;
}

// ── xlsx ─────────────────────────────────────────────

const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const tags = (d: Document | Element, t: string) => Array.from(d.getElementsByTagNameNS("*", t));
const textOf = (e: Element) => tags(e, "t").map((t) => t.textContent ?? "").join("");

function colIndex(ref: string) {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

async function readXlsx(buf: Uint8Array): Promise<Sheet[]> {
  const files = await unzip(buf, (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n));
  const wb = files.get("xl/workbook.xml");
  if (!wb) throw new Error("엑셀 통합 문서가 아니에요. .xlsx 또는 .csv로 저장해 올려 주세요.");
  const shared = files.has("xl/sharedStrings.xml") ? tags(xml(files.get("xl/sharedStrings.xml")!), "si").map(textOf) : [];
  const rels = new Map(
    tags(xml(files.get("xl/_rels/workbook.xml.rels") ?? "<r/>"), "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""]),
  );
  const sheets: Sheet[] = [];
  for (const s of tags(xml(wb), "sheet")) {
    const rid = s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? s.getAttribute("r:id");
    const target = (rels.get(rid) ?? "").replace(/^\/?xl\//, "").replace(/^\//, "");
    const body = files.get("xl/" + target);
    if (!body) continue;
    const rows: (string | number)[][] = [];
    tags(xml(body), "row").forEach((r, ri) => {
      const rIdx = Number(r.getAttribute("r") ?? ri + 1) - 1;
      const row: (string | number)[] = (rows[rIdx] = []);
      tags(r, "c").forEach((c, ci) => {
        const ref = c.getAttribute("r");
        const col = ref ? colIndex(ref) : ci;
        const t = c.getAttribute("t");
        const v = tags(c, "v")[0]?.textContent ?? "";
        let val: string | number = "";
        if (t === "s") val = shared[Number(v)] ?? "";
        else if (t === "inlineStr") val = textOf(c);
        else if (t === "str" || t === "e") val = v;
        else if (t === "b") val = v === "1" ? "TRUE" : "FALSE";
        else if (v !== "") val = Number(v);
        row[col] = val;
      });
    });
    sheets.push({ name: s.getAttribute("name") ?? "시트", rows: Array.from(rows, (r) => Array.from(r ?? [], (c) => c ?? "")) });
  }
  return sheets;
}
