const DATE_RE = /(20\d\d)[-_.]?(\d\d)[-_.]?(\d\d)/;

function pad(n: number): string {
    return n < 10 ? `0${n}` : String(n);
}

/** YYYY-MM-DD from the first date-like match in the file name, else the local date of analyzedAt. */
export function dateFromName(fileName: string, analyzedAt: string): string {
    const m = DATE_RE.exec(fileName);
    if (m) {
        const y = Number(m[1]);
        const mo = Number(m[2]);
        const d = Number(m[3]);
        const dt = new Date(y, mo - 1, d);
        if (
            dt.getFullYear() === y &&
            dt.getMonth() === mo - 1 &&
            dt.getDate() === d
        ) {
            return `${m[1]}-${m[2]}-${m[3]}`;
        }
    }
    const at = new Date(analyzedAt);
    const base = Number.isNaN(at.getTime()) ? new Date() : at;
    return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}`;
}