const PREFIX_NOISE = [
  '国産',
  '北海道産',
  '北海道',
  '九州産',
  '青森県産',
  '特選',
  '厳選',
  'こだわり',
  'おいしい',
  '新鮮',
  '有機',
  'オーガニック',
  '無添加',
  'プレミアム',
  'ジャージー',
  '特濃',
  '毎日',
  '朝採れ',
  '赤玉',
  '白玉',
  '濃厚',
  '超熟',
  'ふんわり',
  '熟成',
];

export function simplifyItemName(rawName: string): string {
  let name = rawName.trim();

  // Remove parenthetical notes and size/pack expressions
  name = name
    .replace(/（[^）]*）/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /\d+(?:\.\d+)?\s*(?:ml|ｍｌ|l|ｌ|リットル|g|ｇ|kg|ｋｇ|枚切?|枚入?|個入?|本入?|袋入?|パック|足組?|ロール|連)/gi,
      ' ',
    )
    .replace(/詰替用|詰め替え用|つめかえ用|徳用|大容量|お徳用/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading/embedded marketing & origin words iteratively
  let changed = true;
  while (changed) {
    changed = false;
    for (const word of PREFIX_NOISE) {
      if (name.startsWith(word) && name.length > word.length) {
        name = name.slice(word.length).trim();
        changed = true;
      } else if (name.includes(word) && name.replace(word, '').trim().length >= 2) {
        name = name.replace(word, '').replace(/\s+/g, ' ').trim();
        changed = true;
      }
    }
  }

  // Canonicalize common staples so different brands/pack sizes group cleanly
  if (
    name.includes('牛乳') &&
    !name.includes('パン') &&
    !name.includes('キャンディ') &&
    !name.includes('プリン')
  ) {
    return '牛乳';
  }
  if (name.includes('豆乳')) return '豆乳';
  if (name.includes('食パン')) return '食パン';
  if (name.includes('トイレットペーパー')) return 'トイレットペーパー';
  if (name.includes('食器用洗剤')) return '食器用洗剤';
  if (name.includes('たまご') || name.includes('卵')) {
    if (name.length <= 8) return 'たまご';
  }

  return name || rawName.trim();
}

export function normalizeItemKey(rawName: string): string {
  return simplifyItemName(rawName)
    .toLowerCase()
    .replace(/[\s・\-_/]+/g, '')
    .trim();
}
