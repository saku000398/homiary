import type {
  InventoryLot,
  RecipeCuisineCode,
  RecipeIngredientStatus,
  RecipeResult,
  RecipeSearchResponse,
} from '../src/types';

interface IngredientMapping {
  patterns: RegExp[];
  jaSearch: string;
  enSearch: string;
  aliases: string[];
}

const INGREDIENT_JA_EN_MAP: IngredientMapping[] = [
  {
    patterns: [/豚こま|豚ロース|豚バラ|豚肉|ぶた|ポーク/i],
    jaSearch: '豚こま',
    enSearch: 'pork',
    aliases: ['pork', 'bacon', 'ham', '豚', 'ぶた', '豚肉', '豚こま', 'ロース', 'バラ'],
  },
  {
    patterns: [/鶏もも|鶏むね|鶏肉|ささみ|とり肉|チキン/i],
    jaSearch: '鶏肉',
    enSearch: 'chicken',
    aliases: ['chicken', '鶏', 'とり', '鶏肉', '鶏もも', '鶏むね', 'ささみ'],
  },
  {
    patterns: [/牛肉|牛こま|ひき肉|ミンチ|ビーフ/i],
    jaSearch: '牛肉',
    enSearch: 'beef',
    aliases: ['beef', 'minced beef', 'ground beef', '牛', '牛肉', 'ひき肉'],
  },
  {
    patterns: [/たまご|卵|玉子/i],
    jaSearch: '卵',
    enSearch: 'egg',
    aliases: ['egg', 'eggs', '卵', 'たまご', '玉子'],
  },
  {
    patterns: [/牛乳|ミルク/i],
    jaSearch: '牛乳',
    enSearch: 'milk',
    aliases: ['milk', 'whole milk', '牛乳', 'ミルク'],
  },
  {
    patterns: [/キャベツ/i],
    jaSearch: 'キャベツ',
    enSearch: 'cabbage',
    aliases: ['cabbage', 'キャベツ'],
  },
  {
    patterns: [/玉ねぎ|たまねぎ|オニオン/i],
    jaSearch: '玉ねぎ',
    enSearch: 'onion',
    aliases: ['onion', 'onions', 'red onion', '玉ねぎ', 'たまねぎ'],
  },
  {
    patterns: [/にんじん|人参/i],
    jaSearch: 'にんじん',
    enSearch: 'carrots',
    aliases: ['carrot', 'carrots', 'にんじん', '人参'],
  },
  {
    patterns: [/じゃがいも|ポテト|男爵|メークイン/i],
    jaSearch: 'じゃがいも',
    enSearch: 'potatoes',
    aliases: ['potato', 'potatoes', 'じゃがいも'],
  },
  {
    patterns: [/トマト|とまと/i],
    jaSearch: 'トマト',
    enSearch: 'tomatoes',
    aliases: ['tomato', 'tomatoes', 'cherry tomatoes', 'トマト'],
  },
  {
    patterns: [/豆腐|とうふ/i],
    jaSearch: '豆腐',
    enSearch: 'tofu',
    aliases: ['tofu', '豆腐', 'とうふ'],
  },
  {
    patterns: [/食パン|パン|バゲット/i],
    jaSearch: '食パン',
    enSearch: 'bread',
    aliases: ['bread', 'toast', 'breadcrumbs', '食パン', 'パン'],
  },
  {
    patterns: [/鮭|サーモン|しゃけ/i],
    jaSearch: '鮭',
    enSearch: 'salmon',
    aliases: ['salmon', '鮭', 'サーモン', 'しゃけ'],
  },
  {
    patterns: [/さば|サバ|鯖/i],
    jaSearch: 'さば',
    enSearch: 'mackerel',
    aliases: ['mackerel', 'さば', 'サバ', '鯖'],
  },
  {
    patterns: [/えび|エビ|海老/i],
    jaSearch: 'えび',
    enSearch: 'prawns',
    aliases: ['prawn', 'prawns', 'shrimp', 'えび', 'エビ'],
  },
  {
    patterns: [/チーズ/i],
    jaSearch: 'チーズ',
    enSearch: 'cheese',
    aliases: ['cheese', 'cheddar', 'parmesan', 'mozzarella', 'チーズ'],
  },
  {
    patterns: [/しめじ|えのき|まいたけ|しいたけ|エリンギ|きのこ|マッシュルーム/i],
    jaSearch: 'きのこ',
    enSearch: 'mushrooms',
    aliases: ['mushroom', 'mushrooms', 'shiitake', 'しめじ', 'えのき', 'しいたけ', 'きのこ'],
  },
  {
    patterns: [/ほうれん草|小松菜/i],
    jaSearch: 'ほうれん草',
    enSearch: 'spinach',
    aliases: ['spinach', 'ほうれん草', '小松菜'],
  },
  {
    patterns: [/長ねぎ|ねぎ|青ねぎ|万能ねぎ/i],
    jaSearch: '長ねぎ',
    enSearch: 'spring onions',
    aliases: ['spring onion', 'spring onions', 'scallion', 'leek', '長ねぎ', 'ねぎ'],
  },
  {
    patterns: [/白菜/i],
    jaSearch: '白菜',
    enSearch: 'cabbage',
    aliases: ['chinese cabbage', 'cabbage', '白菜'],
  },
  {
    patterns: [/大根/i],
    jaSearch: '大根',
    enSearch: 'radish',
    aliases: ['radish', 'daikon', '大根'],
  },
  {
    patterns: [/ピーマン|パプリカ/i],
    jaSearch: 'ピーマン',
    enSearch: 'green pepper',
    aliases: ['pepper', 'bell pepper', 'green pepper', 'red pepper', 'ピーマン', 'パプリカ'],
  },
  {
    patterns: [/もやし/i],
    jaSearch: 'もやし',
    enSearch: 'bean sprouts',
    aliases: ['bean sprouts', 'sprouts', 'もやし'],
  },
  {
    patterns: [/なす|茄子/i],
    jaSearch: 'なす',
    enSearch: 'eggplant',
    aliases: ['eggplant', 'aubergine', 'なす', '茄子'],
  },
  {
    patterns: [/きゅうり|胡瓜/i],
    jaSearch: 'きゅうり',
    enSearch: 'cucumber',
    aliases: ['cucumber', 'きゅうり'],
  },
  {
    patterns: [/ツナ|まぐろ|マグロ/i],
    jaSearch: 'ツナ',
    enSearch: 'tuna',
    aliases: ['tuna', 'ツナ', 'まぐろ'],
  },
  {
    patterns: [/ベーコン/i],
    jaSearch: 'ベーコン',
    enSearch: 'bacon',
    aliases: ['bacon', 'ベーコン'],
  },
  {
    patterns: [/ウインナー|ソーセージ/i],
    jaSearch: 'ウインナー',
    enSearch: 'sausages',
    aliases: ['sausage', 'sausages', 'ウインナー', 'ソーセージ'],
  },
  {
    patterns: [/パスタ|スパゲッティ/i],
    jaSearch: 'パスタ',
    enSearch: 'spaghetti',
    aliases: ['pasta', 'spaghetti', 'macaroni', 'penne', 'パスタ'],
  },
  {
    patterns: [/米|ご飯|ごはん|白米/i],
    jaSearch: 'ご飯',
    enSearch: 'rice',
    aliases: ['rice', 'jasmine rice', 'basmati rice', 'ご飯', 'ごはん', '米'],
  },
  {
    patterns: [/ヨーグルト/i],
    jaSearch: 'ヨーグルト',
    enSearch: 'yogurt',
    aliases: ['yogurt', 'greek yogurt', 'ヨーグルト'],
  },
  {
    patterns: [/バター/i],
    jaSearch: 'バター',
    enSearch: 'butter',
    aliases: ['butter', 'バター'],
  },
  {
    patterns: [/りんご|林檎/i],
    jaSearch: 'りんご',
    enSearch: 'apples',
    aliases: ['apple', 'apples', 'りんご'],
  },
  {
    patterns: [/バナナ/i],
    jaSearch: 'バナナ',
    enSearch: 'banana',
    aliases: ['banana', 'bananas', 'バナナ'],
  },
  {
    patterns: [/レモン/i],
    jaSearch: 'レモン',
    enSearch: 'lemon',
    aliases: ['lemon', 'lemons', 'レモン'],
  },
];

const EN_TO_JA_GLOSS: Record<string, string> = {
  pork: '豚肉',
  'pork chops': '豚ロース',
  chicken: '鶏肉',
  'chicken breast': '鶏むね肉',
  'chicken thighs': '鶏もも肉',
  beef: '牛肉',
  'minced beef': '牛ひき肉',
  egg: '卵',
  eggs: '卵',
  milk: '牛乳',
  cabbage: 'キャベツ',
  onion: '玉ねぎ',
  onions: '玉ねぎ',
  carrot: 'にんじん',
  carrots: 'にんじん',
  potato: 'じゃがいも',
  potatoes: 'じゃがいも',
  tomato: 'トマト',
  tomatoes: 'トマト',
  garlic: 'にんにく',
  ginger: 'しょうが',
  tofu: '豆腐',
  bread: 'パン',
  salmon: 'サーモン・鮭',
  prawns: 'えび',
  shrimp: 'えび',
  cheese: 'チーズ',
  parmesan: '粉チーズ',
  mozzarella: 'モッツァレラチーズ',
  mushroom: 'きのこ',
  mushrooms: 'きのこ',
  spinach: 'ほうれん草',
  rice: 'お米・ご飯',
  pasta: 'パスタ',
  spaghetti: 'スパゲッティ',
  bacon: 'ベーコン',
  butter: 'バター',
  'soy sauce': 'しょうゆ',
  'olive oil': 'オリーブオイル',
  'sesame oil': 'ごま油',
  flour: '小麦粉',
  cornstarch: '片栗粉',
  sugar: '砂糖',
  salt: '塩',
  pepper: 'こしょう',
  'black pepper': '黒こしょう',
  water: '水',
  lemon: 'レモン',
  lime: 'ライム',
  'green pepper': 'ピーマン',
  'red pepper': '赤パプリカ',
  'bean sprouts': 'もやし',
  'spring onions': '長ねぎ',
  scallions: 'ねぎ',
};

const PANTRY_STAPLE_REGEX =
  /^(水|お湯|氷|塩|こしょう|胡椒|塩こしょう|塩胡椒|砂糖|しょうゆ|醤油|みりん|料理酒|酒|酢|サラダ油|油|ごま油|オリーブオイル|バター|薄力粉|片栗粉|コンソメ|鶏ガラスープの素|だしの素|ほんだし|味噌|みそ|ケチャップ|マヨネーズ|ソース|わさび|からし|にんにく|しょうが|water|salt|pepper|black pepper|sugar|olive oil|vegetable oil|oil|sesame oil|soy sauce|vinegar|butter|flour|cornstarch|garlic|ginger)$/i;

export const CUISINE_OPTIONS: {
  code: RecipeCuisineCode;
  label: string;
}[] = [
  { code: 'all', label: 'すべて（日本＋世界）' },
  { code: 'Japanese', label: '日本料理（クラシル）' },
  { code: 'Italian', label: 'イタリア' },
  { code: 'French', label: 'フランス' },
  { code: 'Chinese', label: '中華' },
  { code: 'Thai', label: 'タイ' },
  { code: 'Indian', label: 'インド' },
  { code: 'Mexican', label: 'メキシコ' },
  { code: 'Spanish', label: 'スペイン' },
  { code: 'Vietnamese', label: 'ベトナム' },
  { code: 'Greek', label: 'ギリシャ' },
  { code: 'American', label: 'アメリカ' },
  { code: 'British', label: 'イギリス' },
];

const CUISINE_LABELS_JA: Record<string, string> = {
  Japanese: '日本料理',
  Italian: 'イタリア料理',
  French: 'フランス料理',
  Chinese: '中華料理',
  Thai: 'タイ料理',
  Indian: 'インド料理',
  Mexican: 'メキシコ料理',
  Spanish: 'スペイン料理',
  Vietnamese: 'ベトナム料理',
  Greek: 'ギリシャ料理',
  American: 'アメリカ料理',
  British: 'イギリス料理',
  Turkish: 'トルコ料理',
  Moroccan: 'モロッコ料理',
  Malaysian: 'マレーシア料理',
  Malaysia: 'マレーシア料理',
  Canadian: 'カナダ料理',
  Canada: 'カナダ料理',
  Ukrainian: 'ウクライナ料理',
  Ukraine: 'ウクライナ料理',
  Colombian: 'コロンビア料理',
  Colombia: 'コロンビア料理',
  Polish: 'ポーランド料理',
  Portuguese: 'ポルトガル料理',
  Dutch: 'オランダ料理',
  Egyptian: 'エジプト料理',
  Filipino: 'フィリピン料理',
  Irish: 'アイルランド料理',
  Jamaican: 'ジャマイカ料理',
  Kenyan: 'ケニア料理',
  Norwegian: 'ノルウェー料理',
  Russian: 'ロシア料理',
  Tunisian: 'チュニジア料理',
  Croatian: 'クロアチア料理',
  Australian: 'オーストラリア料理',
  Argentine: 'アルゼンチン料理',
  Brazilian: 'ブラジル料理',
  German: 'ドイツ料理',
  Korean: '韓国料理',
  Indonesian: 'インドネシア料理',
  Venezuelan: 'ベネズエラ料理',
  Algerian: 'アルジェリア料理',
  France: 'フランス料理',
  India: 'インド料理',
  'United States': 'アメリカ料理',
  'United Kingdom': 'イギリス料理',
  Italy: 'イタリア料理',
  China: '中華料理',
  Thailand: 'タイ料理',
  Mexico: 'メキシコ料理',
  Spain: 'スペイン料理',
  Vietnam: 'ベトナム料理',
  Greece: 'ギリシャ料理',
  Japan: '日本料理',
};

const THE_MEAL_DB_AREA_ALIASES: Record<string, string[]> = {
  Italian: ['Italy', 'Italian'],
  French: ['France', 'French'],
  Chinese: ['Chinese', 'China'],
  Thai: ['Thai', 'Thailand'],
  Indian: ['India', 'Indian'],
  Mexican: ['Mexican', 'Mexico'],
  Spanish: ['Spanish', 'Spain'],
  Vietnamese: ['Vietnamese', 'Vietnam'],
  Greek: ['Greek', 'Greece'],
  American: ['United States', 'American'],
  British: ['British', 'United Kingdom'],
};

function sanitizeHttpsUrl(rawUrl: unknown, allowedHostSuffixes?: string[]): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.protocol === 'http:') parsed.protocol = 'https:';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.')
    ) {
      return null;
    }
    if (allowedHostSuffixes && allowedHostSuffixes.length > 0) {
      const ok = allowedHostSuffixes.some(
        (suffix) => host === suffix || host.endsWith(`.${suffix}`),
      );
      if (!ok) return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function parseIsoDurationMinutes(iso?: string): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const hMatch = iso.match(/(\d+)H/i);
  const mMatch = iso.match(/(\d+)M/i);
  const hours = hMatch ? Number(hMatch[1]) : 0;
  const mins = mMatch ? Number(mMatch[1]) : 0;
  const total = hours * 60 + mins;
  return total > 0 ? total : null;
}

export function extractIngredientTerms(itemName: string): {
  ja: string;
  en: string | null;
  aliases: string[];
} {
  const cleaned = itemName
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/\d+(?:\.\d+)?\s*(?:ml|mL|L|g|kg|個|本|枚|袋|丁|パック|玉|切|枚切)/gi, ' ')
    .replace(/^(国産|北海道|こだわり|特選|新鮮|有機|無添加|おいしい)\s*/g, '')
    .trim();

  for (const mapping of INGREDIENT_JA_EN_MAP) {
    if (mapping.patterns.some((re) => re.test(itemName) || re.test(cleaned))) {
      return {
        ja: mapping.jaSearch,
        en: mapping.enSearch,
        aliases: mapping.aliases,
      };
    }
  }

  return {
    ja: cleaned || itemName.trim(),
    en: null,
    aliases: [cleaned || itemName.trim()].filter(Boolean),
  };
}

function stripQuantityFromIngredient(raw: string): string {
  // Japanese format: "豚こま切れ肉 150g" or "キャベツ（1/4個）"
  const parts = raw.trim().split(/\s+/);
  let candidate = parts[0] || raw.trim();
  if (parts.length >= 2 && /^[a-zA-Z]/.test(raw)) {
    // English format: "Pork", "Olive Oil"
    candidate = raw.trim();
  }
  candidate = candidate
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
  return candidate || raw.trim();
}

function formatIngredientDisplayName(rawName: string, isEnglish: boolean): string {
  const base = stripQuantityFromIngredient(rawName);
  if (!isEnglish) return base;
  const lower = base.toLowerCase();
  const exact = EN_TO_JA_GLOSS[lower];
  if (exact) return `${exact} (${base})`;
  for (const [k, v] of Object.entries(EN_TO_JA_GLOSS)) {
    if (lower.includes(k)) {
      return `${v} (${base})`;
    }
  }
  return base;
}

function evaluateIngredientsAgainstFridge(
  rawIngredients: string[],
  isEnglishSource: boolean,
  inventoryItems: Pick<InventoryLot, 'itemName' | 'remainingQuantity' | 'expirationDate'>[],
  expiringNameSet: Set<string>,
): {
  ingredients: RecipeIngredientStatus[];
  matchedInventoryCount: number;
  expiringMatchedCount: number;
  missingCoreCount: number;
  matchedIngredientNames: string[];
} {
  const activeInv = inventoryItems
    .filter((i) => i.remainingQuantity > 0)
    .map((lot) => ({
      lot,
      terms: extractIngredientTerms(lot.itemName),
      isExpiring: expiringNameSet.has(lot.itemName),
    }));

  const matchedItemNamesSet = new Set<string>();
  const expiringMatchedSet = new Set<string>();
  let missingCoreCount = 0;

  const ingredients: RecipeIngredientStatus[] = rawIngredients
    .map((raw) => decodeHtmlEntities(raw))
    .filter(Boolean)
    .map((raw) => {
      const lowerRaw = raw.toLowerCase();
      const baseName = stripQuantityFromIngredient(raw);
      const isPantryStaple = PANTRY_STAPLE_REGEX.test(baseName);

      let matchedLot: (typeof activeInv)[number] | null = null;
      for (const inv of activeInv) {
        const hit = inv.terms.aliases.some((alias) => {
          const a = alias.toLowerCase();
          if (a.length < 2) return false;
          if (/^[a-z\s]+$/.test(a)) {
            const wordRe = new RegExp(`\\b${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`, 'i');
            return wordRe.test(lowerRaw);
          }
          return lowerRaw.includes(a);
        });
        if (hit) {
          if (!matchedLot || (inv.isExpiring && !matchedLot.isExpiring)) {
            matchedLot = inv;
          }
        }
      }

      if (matchedLot) {
        matchedItemNamesSet.add(matchedLot.lot.itemName);
        if (matchedLot.isExpiring) {
          expiringMatchedSet.add(matchedLot.lot.itemName);
        }
      } else if (!isPantryStaple) {
        missingCoreCount += 1;
      }

      return {
        raw,
        displayName: formatIngredientDisplayName(raw, isEnglishSource),
        inStock: Boolean(matchedLot),
        matchedInventoryName: matchedLot ? matchedLot.lot.itemName : null,
        isExpiringMatch: Boolean(matchedLot?.isExpiring),
        isPantryStaple,
      };
    });

  return {
    ingredients,
    matchedInventoryCount: matchedItemNamesSet.size,
    expiringMatchedCount: expiringMatchedSet.size,
    missingCoreCount,
    matchedIngredientNames: Array.from(matchedItemNamesSet),
  };
}

// --- In-memory 10-minute TTL cache ---
const RECIPE_CACHE = new Map<
  string,
  { expiresAt: number; payload: RecipeSearchResponse }
>();
const CACHE_TTL_MS = 10 * 60 * 1000;

// --- Kurashiru Live Scraper (Strict Allowlist + JSON-LD Schema.org Recipe) ---
async function fetchKurashiruRecipes(
  jaTerms: string[],
  limit: number,
  inventoryItems: Pick<InventoryLot, 'itemName' | 'remainingQuantity' | 'expirationDate'>[],
  expiringNameSet: Set<string>,
): Promise<RecipeResult[]> {
  const query = jaTerms.slice(0, 2).join(' ').trim();
  if (!query) return [];

  const searchUrl = `https://www.kurashiru.com/search?query=${encodeURIComponent(query)}`;
  let searchHtml = '';
  try {
    const res = await fetch(searchUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'ja-JP,ja;q=0.9',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    searchHtml = await res.text();
  } catch {
    return [];
  }

  let recipePaths = Array.from(
    new Set(searchHtml.match(/\/recipes\/[0-9a-f]{8}-[0-9a-f-]{27}/gi) || []),
  );

  // If combining 2 ingredients yielded 0 hits, fall back cleanly to the top single expiring ingredient
  if (recipePaths.length === 0 && jaTerms.length > 1) {
    try {
      const fallbackUrl = `https://www.kurashiru.com/search?query=${encodeURIComponent(jaTerms[0])}`;
      const res2 = await fetch(fallbackUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'ja-JP,ja;q=0.9',
        },
        signal: AbortSignal.timeout(6500),
      });
      if (res2.ok) {
        const html2 = await res2.text();
        recipePaths = Array.from(
          new Set(html2.match(/\/recipes\/[0-9a-f]{8}-[0-9a-f-]{27}/gi) || []),
        );
      }
    } catch {
      // ignore
    }
  }

  const chosenPaths = recipePaths.slice(0, limit);
  if (chosenPaths.length === 0) return [];

  const detailPromises = chosenPaths.map(async (relPath): Promise<RecipeResult | null> => {
    if (!/^\/recipes\/[0-9a-f-]+$/i.test(relPath)) return null;
    const detailUrl = `https://www.kurashiru.com${relPath}`;
    try {
      const res = await fetch(detailUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'ja-JP,ja;q=0.9',
        },
        signal: AbortSignal.timeout(6500),
      });
      if (!res.ok) return null;
      const html = await res.text();
      const blocks = html.matchAll(
        /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi,
      );
      for (const match of blocks) {
        try {
          const ld = JSON.parse(match[1]);
          if (ld && ld['@type'] === 'Recipe' && typeof ld.name === 'string') {
            const rawIngs: string[] = Array.isArray(ld.recipeIngredient)
              ? ld.recipeIngredient.filter((x: unknown) => typeof x === 'string')
              : [];
            const steps: string[] = Array.isArray(ld.recipeInstructions)
              ? ld.recipeInstructions
                  .map((st: unknown) =>
                    typeof st === 'string'
                      ? st
                      : st && typeof (st as { text?: string }).text === 'string'
                        ? (st as { text: string }).text
                        : '',
                  )
                  .map((s: string) => decodeHtmlEntities(s))
                  .filter(Boolean)
              : [];

            const rawImage = Array.isArray(ld.image) ? ld.image[0] : ld.image;
            const imageUrl = sanitizeHttpsUrl(rawImage, ['kurashiru.com']);
            const yieldArr = Array.isArray(ld.recipeYield)
              ? ld.recipeYield
              : typeof ld.recipeYield === 'string'
                ? [ld.recipeYield]
                : [];
            const servings =
              yieldArr.find((y: unknown) => typeof y === 'string' && /人前|個|杯/.test(y)) ||
              (typeof yieldArr[0] === 'string' ? yieldArr[0] : null);

            const evalResult = evaluateIngredientsAgainstFridge(
              rawIngs,
              false,
              inventoryItems,
              expiringNameSet,
            );

            return {
              id: `kurashiru-${relPath.replace('/recipes/', '')}`,
              title: decodeHtmlEntities(ld.name),
              description: decodeHtmlEntities(
                typeof ld.description === 'string' ? ld.description : '',
              ),
              sourceName: 'クラシル',
              sourceUrl: detailUrl,
              imageUrl,
              cuisineCode: 'Japanese',
              cuisineLabel: CUISINE_LABELS_JA.Japanese,
              cookMinutes: parseIsoDurationMinutes(ld.totalTime || ld.cookTime),
              servings,
              ingredients: evalResult.ingredients,
              steps,
              matchedInventoryCount: evalResult.matchedInventoryCount,
              expiringMatchedCount: evalResult.expiringMatchedCount,
              missingCoreCount: evalResult.missingCoreCount,
              matchedIngredientNames: evalResult.matchedIngredientNames,
            };
          }
        } catch {
          // continue checking next JSON-LD script block
        }
      }
      return null;
    } catch {
      return null;
    }
  });

  const settled = await Promise.all(detailPromises);
  return settled.filter((r): r is RecipeResult => r !== null);
}

// --- TheMealDB International Live API ---
interface MealDbSummary {
  idMeal: string;
  strMeal: string;
  strMealThumb?: string;
}

interface MealDbFull extends MealDbSummary {
  strArea?: string;
  strCategory?: string;
  strInstructions?: string;
  strSource?: string;
  strYoutube?: string;
  [key: string]: string | undefined;
}

async function fetchMealDbJson<T>(pathAndQuery: string): Promise<T | null> {
  const url = `https://www.themealdb.com/api/json/v1/1/${pathAndQuery}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6500) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchInternationalRecipes(
  enTerms: string[],
  cuisine: RecipeCuisineCode,
  limit: number,
  inventoryItems: Pick<InventoryLot, 'itemName' | 'remainingQuantity' | 'expirationDate'>[],
  expiringNameSet: Set<string>,
): Promise<RecipeResult[]> {
  const candidateIds: string[] = [];
  const seenIds = new Set<string>();
  const addId = (id?: string) => {
    if (id && /^\d+$/.test(id) && !seenIds.has(id)) {
      seenIds.add(id);
      candidateIds.push(id);
    }
  };

  if (cuisine !== 'all' && cuisine !== 'Japanese') {
    const areaCandidates = THE_MEAL_DB_AREA_ALIASES[cuisine] || [cuisine];
    // Country-specific mode: combine Area list with Ingredient hits so matching fridge items rank first
    const [areaResults, ...ingDatasets] = await Promise.all([
      Promise.all(
        areaCandidates.map((areaName) =>
          fetchMealDbJson<{ meals: MealDbSummary[] | null }>(
            `filter.php?a=${encodeURIComponent(areaName)}`,
          ),
        ),
      ),
      ...enTerms.slice(0, 2).map((term) =>
        fetchMealDbJson<{ meals: MealDbSummary[] | null }>(
          `filter.php?i=${encodeURIComponent(term)}`,
        ),
      ),
    ]);

    const areaMealsMap = new Map<string, MealDbSummary>();
    for (const ar of areaResults) {
      for (const m of ar?.meals || []) {
        if (!areaMealsMap.has(m.idMeal)) areaMealsMap.set(m.idMeal, m);
      }
    }
    const areaMeals = Array.from(areaMealsMap.values());
    const areaIdSet = new Set(areaMeals.map((m) => m.idMeal));

    // Intersecting ingredient + selected country first
    for (const ds of ingDatasets) {
      for (const m of ds?.meals || []) {
        if (areaIdSet.has(m.idMeal)) addId(m.idMeal);
      }
    }
    // Fill remaining slots with authentic dishes from that country
    for (const m of areaMeals) {
      if (candidateIds.length >= limit + 4) break;
      addId(m.idMeal);
    }
  } else {
    // Global multi-country mode: fetch ingredient matches across top English terms
    const ingDatasets = await Promise.all(
      enTerms.slice(0, 2).map((term) =>
        fetchMealDbJson<{ meals: MealDbSummary[] | null }>(
          `filter.php?i=${encodeURIComponent(term)}`,
        ),
      ),
    );
    // Also fallback to diverse international showcase areas if needed
    const allIngMeals = ingDatasets.flatMap((d) => d?.meals || []);
    for (const m of allIngMeals) {
      addId(m.idMeal);
    }
    if (candidateIds.length === 0 && enTerms[0]) {
      const searchRes = await fetchMealDbJson<{ meals: MealDbFull[] | null }>(
        `search.php?s=${encodeURIComponent(enTerms[0])}`,
      );
      for (const m of searchRes?.meals || []) {
        addId(m.idMeal);
      }
    }
  }

  // Cap lookup calls to keep latency tight (< 2s)
  const idsToLookup = candidateIds.slice(0, Math.min(limit + 3, 12));
  if (idsToLookup.length === 0) return [];

  const fullMeals = await Promise.all(
    idsToLookup.map(async (id) => {
      const data = await fetchMealDbJson<{ meals: MealDbFull[] | null }>(
        `lookup.php?i=${encodeURIComponent(id)}`,
      );
      return data?.meals?.[0] || null;
    }),
  );

  const validMeals = fullMeals.filter((m): m is MealDbFull => m !== null);
  const results: RecipeResult[] = [];
  const areaCount = new Map<string, number>();

  for (const meal of validMeals) {
    const area = meal.strArea || 'Other';
    // In 'all' mode, enforce country diversity (max 2 per country so user gets truly international results)
    if (cuisine === 'all') {
      const cur = areaCount.get(area) || 0;
      if (cur >= 2 && validMeals.length > 6) continue;
      areaCount.set(area, cur + 1);
    }

    const rawIngredients: string[] = [];
    for (let idx = 1; idx <= 20; idx++) {
      const ing = (meal[`strIngredient${idx}`] || '').trim();
      const meas = (meal[`strMeasure${idx}`] || '').trim();
      if (!ing) continue;
      rawIngredients.push(meas ? `${ing} (${meas})` : ing);
    }

    const steps = (meal.strInstructions || '')
      .split(/\r?\n+/)
      .map((line) => line.replace(/^\d+[\.\)]\s*/, '').trim())
      .filter((line) => line.length > 4);

    const evalResult = evaluateIngredientsAgainstFridge(
      rawIngredients,
      true,
      inventoryItems,
      expiringNameSet,
    );

    const safeExternalSource =
      sanitizeHttpsUrl(meal.strSource) ||
      `https://www.themealdb.com/meal/${encodeURIComponent(meal.idMeal)}`;
    const safeThumb = sanitizeHttpsUrl(meal.strMealThumb, ['themealdb.com']);

    const resolvedAreaLabel = CUISINE_LABELS_JA[area] || area;
    const normalizedCuisineCode = (
      cuisine !== 'all'
        ? cuisine
        : CUISINE_LABELS_JA[area]
          ? area
          : 'Other'
    ) as RecipeResult['cuisineCode'];

    results.push({
      id: `mealdb-${meal.idMeal}`,
      title: meal.strMeal,
      description: `${
        cuisine !== 'all' ? CUISINE_LABELS_JA[cuisine] || resolvedAreaLabel : resolvedAreaLabel
      }${meal.strCategory ? ` · ${meal.strCategory}` : ''}`,
      sourceName: 'TheMealDB',
      sourceUrl: safeExternalSource,
      imageUrl: safeThumb,
      cuisineCode: normalizedCuisineCode,
      cuisineLabel:
        cuisine !== 'all' ? CUISINE_LABELS_JA[cuisine] || resolvedAreaLabel : resolvedAreaLabel,
      cookMinutes: null,
      servings: null,
      ingredients: evalResult.ingredients,
      steps,
      matchedInventoryCount: evalResult.matchedInventoryCount,
      expiringMatchedCount: evalResult.expiringMatchedCount,
      missingCoreCount: evalResult.missingCoreCount,
      matchedIngredientNames: evalResult.matchedIngredientNames,
    });
  }

  return results.slice(0, limit);
}

export async function searchRecipesForInventory(params: {
  ingredients: string[];
  cuisine?: RecipeCuisineCode;
  keyword?: string;
  inventoryItems: Pick<InventoryLot, 'itemName' | 'remainingQuantity' | 'expirationDate'>[];
  expiringItemNames: string[];
}): Promise<RecipeSearchResponse> {
  const cuisine: RecipeCuisineCode = CUISINE_OPTIONS.some(
    (c) => c.code === params.cuisine,
  )
    ? (params.cuisine as RecipeCuisineCode)
    : 'all';

  const cleanInputs = params.ingredients
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5);
  const extraKeyword = (params.keyword || '').trim();

  const jaSet = new Set<string>();
  const enSet = new Set<string>();
  for (const name of cleanInputs) {
    const t = extractIngredientTerms(name);
    if (t.ja) jaSet.add(t.ja);
    if (t.en) enSet.add(t.en);
  }
  if (extraKeyword) {
    const kt = extractIngredientTerms(extraKeyword);
    jaSet.add(kt.ja || extraKeyword);
    if (kt.en) enSet.add(kt.en);
    else if (/^[a-zA-Z\s-]+$/.test(extraKeyword)) enSet.add(extraKeyword.toLowerCase());
  }

  const searchedTermsJa = Array.from(jaSet);
  const searchedTermsEn = Array.from(enSet);

  const cacheKey = JSON.stringify({
    cuisine,
    ja: searchedTermsJa,
    en: searchedTermsEn,
    invNames: params.inventoryItems
      .filter((i) => i.remainingQuantity > 0)
      .map((i) => i.itemName)
      .sort(),
  });
  const now = Date.now();
  const cached = RECIPE_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { ...cached.payload, cached: true };
  }

  const expiringNameSet = new Set(params.expiringItemNames);
  const sourcesUsed: string[] = [];

  const shouldFetchKurashiru =
    searchedTermsJa.length > 0 &&
    (cuisine === 'all' || cuisine === 'Japanese');

  const shouldFetchInternational =
    cuisine !== 'Japanese' && (searchedTermsEn.length > 0 || cuisine !== 'all');

  const [kurashiruList, intlList] = await Promise.all([
    shouldFetchKurashiru
      ? fetchKurashiruRecipes(
          searchedTermsJa,
          cuisine === 'Japanese' ? 6 : 4,
          params.inventoryItems,
          expiringNameSet,
        )
      : Promise.resolve([]),
    shouldFetchInternational
      ? fetchInternationalRecipes(
          searchedTermsEn.length > 0 ? searchedTermsEn : ['pork', 'chicken'],
          cuisine,
          cuisine === 'all' ? 6 : 8,
          params.inventoryItems,
          expiringNameSet,
        )
      : Promise.resolve([]),
  ]);

  if (kurashiruList.length > 0) sourcesUsed.push('クラシル');
  if (intlList.length > 0) sourcesUsed.push('TheMealDB');

  const combined = [...kurashiruList, ...intlList].sort((a, b) => {
    // Sort by expiring inventory matched first, then total fridge matched, then fewest missing items
    if (b.expiringMatchedCount !== a.expiringMatchedCount) {
      return b.expiringMatchedCount - a.expiringMatchedCount;
    }
    if (b.matchedInventoryCount !== a.matchedInventoryCount) {
      return b.matchedInventoryCount - a.matchedInventoryCount;
    }
    return a.missingCoreCount - b.missingCoreCount;
  });

  const payload: RecipeSearchResponse = {
    recipes: combined,
    searchedTermsJa,
    searchedTermsEn,
    sourcesUsed,
    cached: false,
  };

  RECIPE_CACHE.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, payload });
  return payload;
}
