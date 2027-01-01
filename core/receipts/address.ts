export function isJapaneseAddressLine(line: string): boolean {
  if (/〒\s*\d{3}/.test(line)) return true;
  if (
    /(北海道|東京都|大阪府|京都府|.{1,3}県)\s*[^¥\\\d\n]{1,12}(市|区|郡|町|村)/.test(
      line,
    )
  ) {
    return true;
  }
  if (
    /(.{1,5}(?:市|区).{0,10}(?:町|丁目|番地|番|号)|丁目\d|\d+番地|\d+号室|北館|南館|東館|西館|ららぽーと|キャンパスシティ)/.test(
      line,
    ) &&
    !/[¥\\]\s*\d{2,}/.test(line)
  ) {
    return true;
  }
  return false;
}
