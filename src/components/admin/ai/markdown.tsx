import type { ReactNode } from "react";

/**
 * Small, safe Markdown renderer for AKR AI replies: headings, paragraphs, bullet/numbered lists,
 * **bold**, *italic*, `code` and pipe tables. It never renders raw HTML.
 */

function inline(text: string, keyBase: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g).map((chunk, i) => {
    const key = `${keyBase}-${i}`;
    if (chunk.startsWith("**") && chunk.endsWith("**") && chunk.length > 4) return <strong key={key} className="font-semibold">{chunk.slice(2, -2)}</strong>;
    if (chunk.startsWith("`") && chunk.endsWith("`") && chunk.length > 2) return <code key={key} className="rounded bg-ivory-dark px-1 py-0.5 font-mono text-[0.85em]">{chunk.slice(1, -1)}</code>;
    if (chunk.startsWith("*") && chunk.endsWith("*") && chunk.length > 2) return <em key={key}>{chunk.slice(1, -1)}</em>;
    return chunk;
  });
}

const isTableRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const isDivider = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const key = `b${blocks.length}`;
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && isDivider(lines[i + 1]!)) {
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && isTableRow(lines[i]!)) rows.push(cells(lines[i++]!));
      blocks.push(
        <div key={key} className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-max text-left text-[13px]">
            <thead className="bg-ivory text-xs uppercase tracking-wide text-muted">
              <tr>{head.map((h, c) => <th key={c} className="px-3 py-2 font-semibold">{inline(h, `${key}h${c}`)}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row, r) => (
                <tr key={r}>{row.map((cell, c) => <td key={c} className="px-3 py-2 tabular-nums">{inline(cell, `${key}r${r}c${c}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      blocks.push(<p key={key} className="font-semibold text-ink">{inline(heading[2]!, key)}</p>);
      i += 1;
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*([-*•]|\d+[.)])\s+/, ""));
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={key} className={`space-y-1 pl-5 marker:text-gold-dark ${ordered ? "list-decimal" : "list-disc"}`}>
          {items.map((item, n) => <li key={n}>{inline(item, `${key}-${n}`)}</li>)}
        </List>,
      );
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !isTableRow(lines[i]!) && !/^(#{1,4})\s+/.test(lines[i]!) && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i]!)) paragraph.push(lines[i++]!);
    blocks.push(
      <p key={key}>
        {paragraph.map((l, n) => (
          <span key={n}>
            {n > 0 ? <br /> : null}
            {inline(l, `${key}-${n}`)}
          </span>
        ))}
      </p>,
    );
  }
  return <div className="space-y-2.5 break-words">{blocks}</div>;
}
