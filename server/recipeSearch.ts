import type {
  AppLanguage,
  InventoryLot,
  RecipeCuisineCode,
  RecipeIngredientStatus,
  RecipeResult,
  RecipeSearchResponse,
  RecipeSourceName,
} from '../core/types';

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

const PANTRY_STAPLE_REGEX =
  /^(水|お湯|氷|塩|こしょう|胡椒|塩こしょう|塩胡椒|砂糖|しょうゆ|醤油|みりん|料理酒|酒|酢|サラダ油|油|ごま油|オリーブオイル|バター|薄力粉|片栗粉|コンソメ|鶏ガラスープの素|だしの素|ほんだし|味噌|みそ|ケチャップ|マヨネーズ|ソース|わさび|からし|にんにく|しょうが|water|salt|pepper|black pepper|sugar|olive oil|vegetable oil|oil|sesame oil|soy sauce|vinegar|butter|flour|cornstarch|garlic|ginger)$/i;

export const CUISINE_OPTIONS: {
  code: RecipeCuisineCode;
  label: string;
}[] = [
  { code: 'all', label: 'すべて（日本＋世界）' },
  { code: 'Japanese', label: '日本料理' },
  { code: 'Korean', label: '韓国料理' },
  { code: 'Italian', label: 'イタリア料理' },
  { code: 'French', label: 'フランス料理' },
  { code: 'Chinese', label: '中華料理' },
  { code: 'Thai', label: 'タイ料理' },
  { code: 'Indian', label: 'インド料理' },
  { code: 'Mexican', label: 'メキシコ料理' },
  { code: 'Spanish', label: 'スペイン料理' },
  { code: 'Vietnamese', label: 'ベトナム料理' },
  { code: 'Greek', label: 'ギリシャ料理' },
  { code: 'American', label: 'アメリカ料理' },
  { code: 'British', label: 'イギリス料理' },
];

const CUISINE_LABELS_BY_LANG: Record<AppLanguage, Record<string, string>> = {
  ja: {
    Japanese: '日本料理',
    Japan: '日本料理',
    Korean: '韓国料理',
    Korea: '韓国料理',
    Italian: 'イタリア料理',
    Italy: 'イタリア料理',
    French: 'フランス料理',
    France: 'フランス料理',
    Chinese: '中華料理',
    China: '中華料理',
    Thai: 'タイ料理',
    Thailand: 'タイ料理',
    Indian: 'インド料理',
    India: 'インド料理',
    Mexican: 'メキシコ料理',
    Mexico: 'メキシコ料理',
    Spanish: 'スペイン料理',
    Spain: 'スペイン料理',
    Vietnamese: 'ベトナム料理',
    Vietnam: 'ベトナム料理',
    Greek: 'ギリシャ料理',
    Greece: 'ギリシャ料理',
    American: 'アメリカ料理',
    'United States': 'アメリカ料理',
    British: 'イギリス料理',
    'United Kingdom': 'イギリス料理',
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
    Indonesian: 'インドネシア料理',
    Pakistani: 'パキスタン料理',
    Mediterranean: '地中海料理',
    Lebanese: 'レバノン料理',
    Hawaiian: 'ハワイ料理',
    Asian: 'アジア料理',
    Other: '各国料理',
  },
  en: {
    Japanese: 'Japanese',
    Japan: 'Japanese',
    Korean: 'Korean',
    Korea: 'Korean',
    Italian: 'Italian',
    Italy: 'Italian',
    French: 'French',
    France: 'French',
    Chinese: 'Chinese',
    China: 'Chinese',
    Thai: 'Thai',
    Thailand: 'Thai',
    Indian: 'Indian',
    India: 'Indian',
    Mexican: 'Mexican',
    Mexico: 'Mexican',
    Spanish: 'Spanish',
    Spain: 'Spanish',
    Vietnamese: 'Vietnamese',
    Vietnam: 'Vietnamese',
    Greek: 'Greek',
    Greece: 'Greek',
    American: 'American',
    'United States': 'American',
    British: 'British',
    'United Kingdom': 'British',
    Other: 'International',
  },
  zh: {
    Japanese: '日本料理',
    Japan: '日本料理',
    Korean: '韩国料理',
    Korea: '韩国料理',
    Italian: '意大利菜',
    Italy: '意大利菜',
    French: '法国菜',
    France: '法国菜',
    Chinese: '中华料理',
    China: '中华料理',
    Thai: '泰国菜',
    Thailand: '泰国菜',
    Indian: '印度菜',
    India: '印度菜',
    Mexican: '墨西哥菜',
    Mexico: '墨西哥菜',
    Spanish: '西班牙菜',
    Spain: '西班牙菜',
    Vietnamese: '越南菜',
    Vietnam: '越南菜',
    Greek: '希腊菜',
    Greece: '希腊菜',
    American: '美国菜',
    'United States': '美国菜',
    British: '英国菜',
    'United Kingdom': '英国菜',
    Other: '世界美食',
  },
  ko: {
    Japanese: '일본 요리',
    Japan: '일본 요리',
    Korean: '한국 요리',
    Korea: '한국 요리',
    Italian: '이탈리아 요리',
    Italy: '이탈리아 요리',
    French: '프랑스 요리',
    France: '프랑스 요리',
    Chinese: '중화 요리',
    China: '중화 요리',
    Thai: '태국 요리',
    Thailand: '태국 요리',
    Indian: '인도 요리',
    India: '인도 요리',
    Mexican: '멕시코 요리',
    Mexico: '멕시코 요리',
    Spanish: '스페인 요리',
    Spain: '스페인 요리',
    Vietnamese: '베트남 요리',
    Vietnam: '베트남 요리',
    Greek: '그리스 요리',
    Greece: '그리스 요리',
    American: '미국 요리',
    'United States': '미국 요리',
    British: '영국 요리',
    'United Kingdom': '영국 요리',
    Other: '세계 요리',
  },
};

function getCuisineLabel(area: string, lang: AppLanguage): string {
  return (
    CUISINE_LABELS_BY_LANG[lang]?.[area] ||
    CUISINE_LABELS_BY_LANG.ja[area] ||
    area
  );
}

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

const JA_CUISINE_SEARCH_TERMS: Partial<Record<RecipeCuisineCode, string>> = {
  Korean: '韓国風 キムチ',
  Chinese: '中華',
  Italian: 'イタリアン',
  Thai: 'タイ風',
  French: 'フレンチ',
  Indian: 'カレー',
  Mexican: 'タコス',
  Spanish: 'アヒージョ',
};

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function sanitizeHttpsUrl(
  rawUrl: unknown,
  allowedHostSuffixes?: string[],
): string | null {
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
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseIsoDurationMinutes(iso?: unknown): number | null {
  if (typeof iso === 'number' && iso > 0) return iso;
  if (typeof iso !== 'string') return null;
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
    .replace(
      /\d+(?:\.\d+)?\s*(?:ml|mL|L|g|kg|個|本|枚|袋|丁|パック|玉|切|枚切)/gi,
      ' ',
    )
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
  const parts = raw.trim().split(/\s+/);
  let candidate = parts[0] || raw.trim();
  if (parts.length >= 2 && /^[a-zA-Z]/.test(raw)) {
    candidate = raw.trim();
  }
  candidate = candidate
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
  return candidate || raw.trim();
}

function evaluateIngredientsAgainstFridge(
  rawIngredients: string[],
  inventoryItems: Pick<
    InventoryLot,
    'itemName' | 'remainingQuantity' | 'expirationDate'
  >[],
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
            const wordRe = new RegExp(
              `\\b${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`,
              'i',
            );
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
        displayName: baseName,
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

// --- Shared Schema.org JSON-LD Recipe Extractor ---
interface ParsedJsonLdRecipe {
  title: string;
  description: string;
  imageUrl: string | null;
  ingredients: string[];
  steps: string[];
  cookMinutes: number | null;
  servings: string | null;
}

function flattenInstructions(raw: unknown): string[] {
  if (!raw) return [];
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n+/)
      .map((s) => decodeHtmlEntities(s))
      .filter((s) => s.length > 2);
  }
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        const clean = decodeHtmlEntities(item);
        if (clean) out.push(clean);
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        if (typeof obj.text === 'string') {
          const clean = decodeHtmlEntities(obj.text);
          if (clean) out.push(clean);
        } else if (Array.isArray(obj.itemListElement)) {
          out.push(...flattenInstructions(obj.itemListElement));
        }
      }
    }
    return out;
  }
  return [];
}

function extractImageUrlFromLd(rawImage: unknown): string | null {
  if (typeof rawImage === 'string') return sanitizeHttpsUrl(rawImage);
  if (Array.isArray(rawImage)) {
    for (const entry of rawImage) {
      const found = extractImageUrlFromLd(entry);
      if (found) return found;
    }
  }
  if (rawImage && typeof rawImage === 'object') {
    const obj = rawImage as { url?: unknown };
    if (typeof obj.url === 'string') return sanitizeHttpsUrl(obj.url);
  }
  return null;
}

function extractRecipeJsonLdFromHtml(html: string): ParsedJsonLdRecipe | null {
  const blocks = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const match of blocks) {
    try {
      const parsed = JSON.parse(match[1]);
      const candidates: Record<string, unknown>[] = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];

      for (const item of candidates) {
        if (!item || typeof item !== 'object') continue;
        const t = item['@type'];
        const isRecipe =
          t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'));
        if (!isRecipe || typeof item.name !== 'string') continue;

        const ingredients: string[] = Array.isArray(item.recipeIngredient)
          ? item.recipeIngredient
              .filter((x): x is string => typeof x === 'string')
              .map((s) => decodeHtmlEntities(s))
              .filter(Boolean)
          : [];
        const steps = flattenInstructions(item.recipeInstructions);
        const yieldArr = Array.isArray(item.recipeYield)
          ? item.recipeYield
          : typeof item.recipeYield === 'string' || typeof item.recipeYield === 'number'
            ? [String(item.recipeYield)]
            : [];
        const servings =
          yieldArr.find(
            (y): y is string =>
              typeof y === 'string' && /人|個|杯|serv/i.test(y),
          ) || (typeof yieldArr[0] === 'string' ? yieldArr[0] : null);

        return {
          title: decodeHtmlEntities(item.name),
          description: decodeHtmlEntities(
            typeof item.description === 'string' ? item.description : '',
          ),
          imageUrl: extractImageUrlFromLd(item.image),
          ingredients,
          steps,
          cookMinutes: parseIsoDurationMinutes(
            item.totalTime || item.cookTime || item.prepTime,
          ),
          servings,
        };
      }
    } catch {
      // ignore invalid JSON-LD block
    }
  }
  return null;
}

// --- Generic HTML Search + JSON-LD Recipe Site Fetcher ---
async function fetchHtmlJsonLdSource(params: {
  sourceName: RecipeSourceName;
  baseOrigin: string;
  buildSearchUrl: (query: string) => string;
  linkRegex: RegExp;
  queries: string[];
  limit: number;
  cuisineCode: RecipeResult['cuisineCode'];
  sourceLanguage: 'ja' | 'en';
  targetLanguage: AppLanguage;
  inventoryItems: Pick<
    InventoryLot,
    'itemName' | 'remainingQuantity' | 'expirationDate'
  >[];
  expiringNameSet: Set<string>;
}): Promise<RecipeResult[]> {
  let foundPaths: string[] = [];
  for (const q of params.queries) {
    if (!q.trim()) continue;
    try {
      const res = await fetch(params.buildSearchUrl(q), {
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language':
            params.sourceLanguage === 'ja'
              ? 'ja-JP,ja;q=0.9'
              : 'en-US,en;q=0.9',
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const html = await res.text();
      const matches = Array.from(new Set(html.match(params.linkRegex) || []));
      if (matches.length > 0) {
        foundPaths = matches;
        break;
      }
    } catch {
      // try next fallback query
    }
  }

  const chosen = foundPaths.slice(0, params.limit);
  if (chosen.length === 0) return [];

  const settled = await Promise.all(
    chosen.map(async (rawPath): Promise<RecipeResult | null> => {
      const detailUrl = rawPath.startsWith('http')
        ? sanitizeHttpsUrl(rawPath)
        : sanitizeHttpsUrl(`${params.baseOrigin}${rawPath}`);
      if (!detailUrl) return null;

      try {
        const res = await fetch(detailUrl, {
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language':
              params.sourceLanguage === 'ja'
                ? 'ja-JP,ja;q=0.9'
                : 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return null;
        const html = await res.text();
        const ld = extractRecipeJsonLdFromHtml(html);
        if (!ld || ld.ingredients.length === 0) return null;

        const evalResult = evaluateIngredientsAgainstFridge(
          ld.ingredients,
          params.inventoryItems,
          params.expiringNameSet,
        );

        const slugId = rawPath
          .replace(/[^a-zA-Z0-9_-]/g, '-')
          .replace(/-+/g, '-')
          .slice(0, 60);

        return {
          id: `${params.sourceName}-${slugId}`,
          title: ld.title,
          originalTitle: ld.title,
          description: ld.description,
          sourceName: params.sourceName,
          sourceUrl: detailUrl,
          imageUrl: ld.imageUrl,
          cuisineCode: params.cuisineCode,
          cuisineLabel: getCuisineLabel(
            params.cuisineCode,
            params.targetLanguage,
          ),
          sourceLanguage: params.sourceLanguage,
          cookMinutes: ld.cookMinutes,
          servings: ld.servings,
          ingredients: evalResult.ingredients,
          steps: ld.steps,
          matchedInventoryCount: evalResult.matchedInventoryCount,
          expiringMatchedCount: evalResult.expiringMatchedCount,
          missingCoreCount: evalResult.missingCoreCount,
          matchedIngredientNames: evalResult.matchedIngredientNames,
        };
      } catch {
        return null;
      }
    }),
  );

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
  [key: string]: string | undefined;
}

async function fetchMealDbJson<T>(pathAndQuery: string): Promise<T | null> {
  const url = `https://www.themealdb.com/api/json/v1/1/${pathAndQuery}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchTheMealDbRecipes(
  enTerms: string[],
  cuisine: RecipeCuisineCode,
  limit: number,
  targetLanguage: AppLanguage,
  inventoryItems: Pick<
    InventoryLot,
    'itemName' | 'remainingQuantity' | 'expirationDate'
  >[],
  expiringNameSet: Set<string>,
): Promise<RecipeResult[]> {
  if (cuisine === 'Korean') return []; // TheMealDB does not host Korean area directly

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

    for (const ds of ingDatasets) {
      for (const m of ds?.meals || []) {
        if (areaIdSet.has(m.idMeal)) addId(m.idMeal);
      }
    }
    for (const m of areaMeals) {
      if (candidateIds.length >= limit + 2) break;
      addId(m.idMeal);
    }
  } else {
    const ingDatasets = await Promise.all(
      enTerms.slice(0, 2).map((term) =>
        fetchMealDbJson<{ meals: MealDbSummary[] | null }>(
          `filter.php?i=${encodeURIComponent(term)}`,
        ),
      ),
    );
    for (const ds of ingDatasets) {
      for (const m of ds?.meals || []) {
        addId(m.idMeal);
      }
    }
    if (candidateIds.length === 0 && enTerms[0]) {
      const searchRes = await fetchMealDbJson<{ meals: MealDbFull[] | null }>(
        `search.php?s=${encodeURIComponent(enTerms[0])}`,
      );
      for (const m of searchRes?.meals || []) addId(m.idMeal);
    }
  }

  const idsToLookup = candidateIds.slice(0, Math.min(limit + 2, 8));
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
    if (cuisine === 'all') {
      const cur = areaCount.get(area) || 0;
      if (cur >= 2 && validMeals.length > 4) continue;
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
      inventoryItems,
      expiringNameSet,
    );

    const safeExternalSource =
      sanitizeHttpsUrl(meal.strSource) ||
      `https://www.themealdb.com/meal/${encodeURIComponent(meal.idMeal)}`;
    const safeThumb = sanitizeHttpsUrl(meal.strMealThumb, ['themealdb.com']);

    const areaKey = cuisine !== 'all' ? cuisine : area;
    const cuisineCode = (
      CUISINE_LABELS_BY_LANG.ja[areaKey] ? areaKey : 'Other'
    ) as RecipeResult['cuisineCode'];

    results.push({
      id: `mealdb-${meal.idMeal}`,
      title: meal.strMeal,
      originalTitle: meal.strMeal,
      description: `${getCuisineLabel(areaKey, targetLanguage)}${meal.strCategory ? ` · ${meal.strCategory}` : ''}`,
      sourceName: 'TheMealDB',
      sourceUrl: safeExternalSource,
      imageUrl: safeThumb,
      cuisineCode,
      cuisineLabel: getCuisineLabel(areaKey, targetLanguage),
      sourceLanguage: 'en',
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

// --- DummyJSON International Recipes (Cached Dataset: Korean, Italian, Mexican, Indian, Thai, Japanese, etc.) ---
interface DummyJsonRecipe {
  id: number;
  name: string;
  ingredients: string[];
  instructions: string[];
  prepTimeMinutes?: number;
  cookTimeMinutes?: number;
  servings?: number;
  cuisine: string;
  image?: string;
  tags?: string[];
}

let dummyJsonCache: { expiresAt: number; recipes: DummyJsonRecipe[] } | null =
  null;

async function fetchDummyJsonRecipes(
  enTerms: string[],
  cuisine: RecipeCuisineCode,
  limit: number,
  targetLanguage: AppLanguage,
  inventoryItems: Pick<
    InventoryLot,
    'itemName' | 'remainingQuantity' | 'expirationDate'
  >[],
  expiringNameSet: Set<string>,
): Promise<RecipeResult[]> {
  try {
    const now = Date.now();
    if (!dummyJsonCache || dummyJsonCache.expiresAt <= now) {
      const r = await fetch('https://dummyjson.com/recipes?limit=50', {
        signal: AbortSignal.timeout(5500),
      });
      if (!r.ok) return [];
      const data = (await r.json()) as { recipes?: DummyJsonRecipe[] };
      if (!Array.isArray(data.recipes)) return [];
      dummyJsonCache = {
        expiresAt: now + 60 * 60 * 1000,
        recipes: data.recipes,
      };
    }

    const candidates = dummyJsonCache.recipes.filter((r) => {
      if (cuisine === 'all') return true;
      if (r.cuisine.toLowerCase() === cuisine.toLowerCase()) return true;
      if (
        cuisine === 'Chinese' &&
        (r.cuisine === 'Asian' || r.tags?.some((t) => /chinese|wok|stir/i.test(t)))
      ) {
        return true;
      }
      return false;
    });

    const scored = candidates
      .map((r) => {
        const evalResult = evaluateIngredientsAgainstFridge(
          r.ingredients || [],
          inventoryItems,
          expiringNameSet,
        );
        const termHit = enTerms.some((term) =>
          `${r.name} ${(r.ingredients || []).join(' ')}`
            .toLowerCase()
            .includes(term.toLowerCase()),
        );
        return { r, evalResult, termHit };
      })
      .sort((a, b) => {
        if (a.termHit !== b.termHit) return a.termHit ? -1 : 1;
        return (
          b.evalResult.matchedInventoryCount -
          a.evalResult.matchedInventoryCount
        );
      })
      .slice(0, limit);

    return scored.map(({ r, evalResult }) => {
      const cuisineCode = (
        CUISINE_LABELS_BY_LANG.ja[r.cuisine] ? r.cuisine : 'Other'
      ) as RecipeResult['cuisineCode'];
      const totalMin = (r.prepTimeMinutes || 0) + (r.cookTimeMinutes || 0);
      return {
        id: `dummyjson-${r.id}`,
        title: r.name,
        originalTitle: r.name,
        description: `${getCuisineLabel(r.cuisine, targetLanguage)}${r.tags?.length ? ` · ${r.tags.slice(0, 2).join(', ')}` : ''}`,
        sourceName: 'DummyJSON',
        sourceUrl: `https://dummyjson.com/recipes/${r.id}`,
        imageUrl: sanitizeHttpsUrl(r.image),
        cuisineCode,
        cuisineLabel: getCuisineLabel(r.cuisine, targetLanguage),
        sourceLanguage: 'en',
        cookMinutes: totalMin > 0 ? totalMin : null,
        servings: r.servings ? `${r.servings}人分` : null,
        ingredients: evalResult.ingredients,
        steps: r.instructions || [],
        matchedInventoryCount: evalResult.matchedInventoryCount,
        expiringMatchedCount: evalResult.expiringMatchedCount,
        missingCoreCount: evalResult.missingCoreCount,
        matchedIngredientNames: evalResult.matchedIngredientNames,
      };
    });
  } catch {
    return [];
  }
}

// --- Forkify Recipe API ---
interface ForkifySummary {
  recipe_id: string;
  title: string;
  publisher: string;
  source_url: string;
  image_url: string;
}

interface ForkifyDetail extends ForkifySummary {
  ingredients: string[];
}

const FORKIFY_CUISINE_QUERIES: Partial<Record<RecipeCuisineCode, string>> = {
  Italian: 'pasta',
  Mexican: 'tacos',
  French: 'garlic',
  Indian: 'curry',
  American: 'burger',
  Chinese: 'chicken',
  Spanish: 'rice',
  Greek: 'salad',
};

async function fetchForkifyRecipes(
  enTerms: string[],
  cuisine: RecipeCuisineCode,
  limit: number,
  targetLanguage: AppLanguage,
  inventoryItems: Pick<
    InventoryLot,
    'itemName' | 'remainingQuantity' | 'expirationDate'
  >[],
  expiringNameSet: Set<string>,
): Promise<RecipeResult[]> {
  if (cuisine === 'Japanese' || cuisine === 'Korean') return [];

  const q =
    cuisine !== 'all'
      ? FORKIFY_CUISINE_QUERIES[cuisine] || enTerms[0] || 'chicken'
      : enTerms[0] || 'pork';

  try {
    const res = await fetch(
      `https://forkify-api.herokuapp.com/api/search?q=${encodeURIComponent(q)}`,
      { signal: AbortSignal.timeout(5500) },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { recipes?: ForkifySummary[] };
    const top = (data.recipes || []).slice(0, limit);
    if (top.length === 0) return [];

    const details = await Promise.all(
      top.map(async (item): Promise<RecipeResult | null> => {
        try {
          const dr = await fetch(
            `https://forkify-api.herokuapp.com/api/get?rId=${encodeURIComponent(item.recipe_id)}`,
            { signal: AbortSignal.timeout(5000) },
          );
          if (!dr.ok) return null;
          const dj = (await dr.json()) as { recipe?: ForkifyDetail };
          const detail = dj.recipe;
          if (!detail || !Array.isArray(detail.ingredients)) return null;

          const evalResult = evaluateIngredientsAgainstFridge(
            detail.ingredients,
            inventoryItems,
            expiringNameSet,
          );
          const safeSrc = sanitizeHttpsUrl(detail.source_url);
          if (!safeSrc) return null;

          const cuisineCode = (
            cuisine !== 'all' ? cuisine : 'American'
          ) as RecipeResult['cuisineCode'];

          return {
            id: `forkify-${detail.recipe_id}`,
            title: decodeHtmlEntities(detail.title),
            originalTitle: decodeHtmlEntities(detail.title),
            description: `${getCuisineLabel(cuisineCode, targetLanguage)} · ${detail.publisher}`,
            sourceName: 'Forkify',
            sourceUrl: safeSrc,
            imageUrl: sanitizeHttpsUrl(detail.image_url),
            cuisineCode,
            cuisineLabel: getCuisineLabel(cuisineCode, targetLanguage),
            sourceLanguage: 'en',
            cookMinutes: null,
            servings: null,
            ingredients: evalResult.ingredients,
            steps: [],
            matchedInventoryCount: evalResult.matchedInventoryCount,
            expiringMatchedCount: evalResult.expiringMatchedCount,
            missingCoreCount: evalResult.missingCoreCount,
            matchedIngredientNames: evalResult.matchedIngredientNames,
          };
        } catch {
          return null;
        }
      }),
    );

    return details.filter((r): r is RecipeResult => r !== null);
  } catch {
    return [];
  }
}

// --- Live Machine Translation (Google Translate batchexecute primary + MyMemory fallback, with Cache) ---
const TRANSLATION_CACHE = new Map<string, string>();
const TRANSLATION_LANG_MAP: Record<AppLanguage, string> = {
  ja: 'ja',
  en: 'en',
  zh: 'zh-CN',
  ko: 'ko',
};

async function translateViaGoogleBatch(
  text: string,
  srcLang: 'ja' | 'en',
  tl: string,
): Promise<string | null> {
  try {
    const payload = JSON.stringify([
      [['MkEWBc', JSON.stringify([[text, srcLang, tl, true], [null]]), null, 'generic']],
    ]);
    const res = await fetch(
      'https://translate.google.com/_/TranslateWebserverUi/data/batchexecute',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: 'f.req=' + encodeURIComponent(payload),
        signal: AbortSignal.timeout(5500),
      },
    );
    if (!res.ok) return null;
    const raw = await res.text();
    for (const line of raw.split('\n')) {
      if (!line.includes('MkEWBc')) continue;
      const outer = JSON.parse(line);
      const inner = JSON.parse(outer?.[0]?.[2]);
      const sentences = inner?.[1]?.[0]?.[0]?.[5];
      if (Array.isArray(sentences)) {
        const joined = sentences
          .map((s: unknown) => (Array.isArray(s) && typeof s[0] === 'string' ? s[0] : ''))
          .join('')
          .trim();
        if (joined) return joined;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function translateTextSingle(
  text: string,
  srcLang: 'ja' | 'en',
  targetLang: AppLanguage,
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed || srcLang === targetLang) return text;
  const tl = TRANSLATION_LANG_MAP[targetLang] || 'ja';
  const cacheKey = `${srcLang}|${tl}|${trimmed}`;
  const hit = TRANSLATION_CACHE.get(cacheKey);
  if (hit) return hit;

  const googleResult = await translateViaGoogleBatch(
    trimmed.slice(0, 1500),
    srcLang,
    tl,
  );
  if (googleResult) {
    if (TRANSLATION_CACHE.size > 5000) TRANSLATION_CACHE.clear();
    TRANSLATION_CACHE.set(cacheKey, googleResult);
    return googleResult;
  }

  // Secondary fallback: MyMemory for short strings
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      trimmed.slice(0, 450),
    )}&langpair=${encodeURIComponent(`${srcLang}|${tl}`)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return text;
    const data = (await res.json()) as {
      responseData?: { translatedText?: string };
    };
    const translated = data?.responseData?.translatedText;
    if (
      typeof translated === 'string' &&
      translated.trim() &&
      !translated.includes('MYMEMORY WARNING') &&
      !translated.includes('QUERY LENGTH LIMIT')
    ) {
      if (TRANSLATION_CACHE.size > 5000) TRANSLATION_CACHE.clear();
      TRANSLATION_CACHE.set(cacheKey, translated.trim());
      return translated.trim();
    }
    return text;
  } catch {
    return text;
  }
}

async function translateLinesBatch(
  lines: string[],
  srcLang: 'ja' | 'en',
  targetLang: AppLanguage,
): Promise<string[]> {
  if (lines.length === 0 || srcLang === targetLang) return lines;

  // Keep track of only non-empty indices so empty entries never break line-count alignment
  const nonEmptyEntries: { idx: number; clean: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const clean = lines[i].replace(/\r?\n/g, ' ').trim();
    if (clean) nonEmptyEntries.push({ idx: i, clean });
  }
  if (nonEmptyEntries.length === 0) return lines;

  const chunks: { entries: { idx: number; clean: string }[]; joined: string }[] =
    [];
  let cur: { idx: number; clean: string }[] = [];
  let curLen = 0;

  for (const entry of nonEmptyEntries) {
    if (cur.length > 0 && curLen + entry.clean.length + 1 > 1100) {
      chunks.push({
        entries: cur,
        joined: cur.map((e) => e.clean).join('\n'),
      });
      cur = [entry];
      curLen = entry.clean.length;
    } else {
      cur.push(entry);
      curLen += entry.clean.length + 1;
    }
  }
  if (cur.length > 0) {
    chunks.push({
      entries: cur,
      joined: cur.map((e) => e.clean).join('\n'),
    });
  }

  const out = [...lines];
  for (const chunk of chunks) {
    const translated = await translateTextSingle(
      chunk.joined,
      srcLang,
      targetLang,
    );
    const split = translated
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (split.length === chunk.entries.length) {
      for (let k = 0; k < chunk.entries.length; k++) {
        out[chunk.entries[k].idx] = split[k] || chunk.entries[k].clean;
      }
    } else if (chunk.entries.length === 1) {
      out[chunk.entries[0].idx] = translated.trim() || chunk.entries[0].clean;
    } else {
      for (const entry of chunk.entries.slice(0, 8)) {
        out[entry.idx] = await translateTextSingle(
          entry.clean,
          srcLang,
          targetLang,
        );
      }
    }
  }
  return out;
}

async function translateRecipeToAppLanguage(
  recipe: RecipeResult,
  targetLanguage: AppLanguage,
): Promise<RecipeResult> {
  const srcLang = recipe.sourceLanguage || 'en';
  if (srcLang === targetLanguage) {
    return { ...recipe, translatedToLanguage: targetLanguage };
  }

  const ingInputs = recipe.ingredients.map((i) => i.raw);
  const stepInputs = recipe.steps.slice(0, 10);

  const [translatedTitle, translatedDesc, translatedIngs, translatedSteps] =
    await Promise.all([
      translateTextSingle(recipe.title, srcLang, targetLanguage),
      recipe.description
        ? translateTextSingle(recipe.description, srcLang, targetLanguage)
        : Promise.resolve(''),
      translateLinesBatch(ingInputs, srcLang, targetLanguage),
      translateLinesBatch(stepInputs, srcLang, targetLanguage),
    ]);

  const translatedIngredients: RecipeIngredientStatus[] = recipe.ingredients.map(
    (ing, idx) => {
      const tr = translatedIngs[idx] || ing.raw;
      return {
        ...ing,
        raw: tr !== ing.raw ? `${tr} (${ing.raw})` : ing.raw,
        displayName:
          tr !== ing.raw
            ? stripQuantityFromIngredient(tr) || ing.displayName
            : ing.displayName,
      };
    },
  );

  return {
    ...recipe,
    title: translatedTitle || recipe.title,
    originalTitle: recipe.originalTitle || recipe.title,
    description: translatedDesc || recipe.description,
    ingredients: translatedIngredients,
    steps: translatedSteps.length > 0 ? translatedSteps : recipe.steps,
    translatedToLanguage: targetLanguage,
  };
}

// --- In-memory 10-minute TTL cache ---
const RECIPE_CACHE = new Map<
  string,
  { expiresAt: number; payload: RecipeSearchResponse }
>();
const CACHE_TTL_MS = 10 * 60 * 1000;

export async function searchRecipesForInventory(params: {
  ingredients: string[];
  cuisine?: RecipeCuisineCode;
  keyword?: string;
  targetLanguage?: AppLanguage;
  inventoryItems: Pick<
    InventoryLot,
    'itemName' | 'remainingQuantity' | 'expirationDate'
  >[];
  expiringItemNames: string[];
}): Promise<RecipeSearchResponse> {
  const cuisine: RecipeCuisineCode = CUISINE_OPTIONS.some(
    (c) => c.code === params.cuisine,
  )
    ? (params.cuisine as RecipeCuisineCode)
    : 'all';

  const targetLanguage: AppLanguage = params.targetLanguage || 'ja';

  const cleanInputs = params.ingredients
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4);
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
    else if (/^[a-zA-Z\s-]+$/.test(extraKeyword)) {
      enSet.add(extraKeyword.toLowerCase());
    }
  }

  const searchedTermsJa = Array.from(jaSet);
  const searchedTermsEn = Array.from(enSet);

  const cacheKey = JSON.stringify({
    cuisine,
    targetLanguage,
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
  const jaQuery2 = searchedTermsJa.slice(0, 2).join(' ').trim();
  const jaQuery1 = searchedTermsJa[0] || '';
  const jaQueries = Array.from(new Set([jaQuery2, jaQuery1].filter(Boolean)));
  const jaCuisineHint = JA_CUISINE_SEARCH_TERMS[cuisine] || '';

  const includeJapaneseSites =
    searchedTermsJa.length > 0 &&
    (cuisine === 'all' || cuisine === 'Japanese');

  // For Korean or other cuisines, also allow BBC Good Food & DummyJSON + TheMealDB + Forkify
  const includeInternationalSites = cuisine !== 'Japanese';
  const bbcQuery =
    cuisine === 'all'
      ? searchedTermsEn.slice(0, 2).join(' ') || 'pork cabbage'
      : `${cuisine.toLowerCase()} ${searchedTermsEn[0] || ''}`.trim();

  const tasks: Promise<RecipeResult[]>[] = [];

  if (includeJapaneseSites) {
    const perSiteLimit = cuisine === 'Japanese' ? 3 : 2;
    tasks.push(
      fetchHtmlJsonLdSource({
        sourceName: 'クラシル',
        baseOrigin: 'https://www.kurashiru.com',
        buildSearchUrl: (q) =>
          `https://www.kurashiru.com/search?query=${encodeURIComponent(q)}`,
        linkRegex: /\/recipes\/[0-9a-f]{8}-[0-9a-f-]{27}/gi,
        queries: jaQueries,
        limit: perSiteLimit,
        cuisineCode: 'Japanese',
        sourceLanguage: 'ja',
        targetLanguage,
        inventoryItems: params.inventoryItems,
        expiringNameSet,
      }),
      fetchHtmlJsonLdSource({
        sourceName: 'デリッシュキッチン',
        baseOrigin: 'https://delishkitchen.tv',
        buildSearchUrl: (q) =>
          `https://delishkitchen.tv/search?q=${encodeURIComponent(q)}`,
        linkRegex: /\/recipes\/\d{10,24}/g,
        queries: jaQueries,
        limit: perSiteLimit,
        cuisineCode: 'Japanese',
        sourceLanguage: 'ja',
        targetLanguage,
        inventoryItems: params.inventoryItems,
        expiringNameSet,
      }),
      fetchHtmlJsonLdSource({
        sourceName: '味の素パーク',
        baseOrigin: 'https://park.ajinomoto.co.jp',
        buildSearchUrl: (q) =>
          `https://park.ajinomoto.co.jp/recipe/search/?search_word=${encodeURIComponent(q)}`,
        linkRegex: /\/recipe\/card\/\d+\//g,
        queries: jaQueries,
        limit: perSiteLimit,
        cuisineCode: 'Japanese',
        sourceLanguage: 'ja',
        targetLanguage,
        inventoryItems: params.inventoryItems,
        expiringNameSet,
      }),
      fetchHtmlJsonLdSource({
        sourceName: '楽天レシピ',
        baseOrigin: 'https://recipe.rakuten.co.jp',
        buildSearchUrl: (q) =>
          `https://recipe.rakuten.co.jp/search/${encodeURIComponent(q)}/`,
        linkRegex: /\/recipe\/\d+\//g,
        queries: jaQueries,
        limit: perSiteLimit,
        cuisineCode: 'Japanese',
        sourceLanguage: 'ja',
        targetLanguage,
        inventoryItems: params.inventoryItems,
        expiringNameSet,
      }),
    );
  } else if (jaCuisineHint && jaQuery1) {
    // Also fetch Japanese-language recipes matching the requested cuisine (e.g. 韓国風 キムチ) from DelishKitchen/Kurashiru
    tasks.push(
      fetchHtmlJsonLdSource({
        sourceName: 'クラシル',
        baseOrigin: 'https://www.kurashiru.com',
        buildSearchUrl: (q) =>
          `https://www.kurashiru.com/search?query=${encodeURIComponent(q)}`,
        linkRegex: /\/recipes\/[0-9a-f]{8}-[0-9a-f-]{27}/gi,
        queries: [`${jaCuisineHint} ${jaQuery1}`.trim(), jaCuisineHint],
        limit: 2,
        cuisineCode: cuisine as RecipeResult['cuisineCode'],
        sourceLanguage: 'ja',
        targetLanguage,
        inventoryItems: params.inventoryItems,
        expiringNameSet,
      }),
    );
  }

  if (includeInternationalSites) {
    const enList = searchedTermsEn.length > 0 ? searchedTermsEn : ['pork', 'chicken'];
    tasks.push(
      fetchTheMealDbRecipes(
        enList,
        cuisine,
        cuisine === 'all' ? 4 : 5,
        targetLanguage,
        params.inventoryItems,
        expiringNameSet,
      ),
      fetchHtmlJsonLdSource({
        sourceName: 'BBC Good Food',
        baseOrigin: 'https://www.bbcgoodfood.com',
        buildSearchUrl: (q) =>
          `https://www.bbcgoodfood.com/search?q=${encodeURIComponent(q)}`,
        linkRegex: /\/recipes\/[a-z0-9-]+/gi,
        queries:
          cuisine === 'all'
            ? [bbcQuery, enList[0]]
            : [bbcQuery, cuisine.toLowerCase()],
        limit: cuisine === 'Korean' ? 4 : 3,
        cuisineCode: (cuisine === 'all'
          ? 'British'
          : cuisine) as RecipeResult['cuisineCode'],
        sourceLanguage: 'en',
        targetLanguage,
        inventoryItems: params.inventoryItems,
        expiringNameSet,
      }),
      fetchDummyJsonRecipes(
        enList,
        cuisine,
        cuisine === 'all' ? 3 : 4,
        targetLanguage,
        params.inventoryItems,
        expiringNameSet,
      ),
      fetchForkifyRecipes(
        enList,
        cuisine,
        cuisine === 'all' ? 2 : 3,
        targetLanguage,
        params.inventoryItems,
        expiringNameSet,
      ),
    );
  } else if (cuisine === 'Japanese') {
    // Also include Japanese dishes from TheMealDB & DummyJSON so international Japanese recipes appear too
    const enList = searchedTermsEn.length > 0 ? searchedTermsEn : ['chicken'];
    tasks.push(
      fetchDummyJsonRecipes(
        enList,
        'Japanese',
        2,
        targetLanguage,
        params.inventoryItems,
        expiringNameSet,
      ),
    );
  }

  const nestedLists = await Promise.all(tasks);
  const rawCombined = nestedLists.flat();

  // Deduplicate by normalized title and cap to top 14 balanced results
  const seenTitles = new Set<string>();
  const deduped: RecipeResult[] = [];
  for (const r of rawCombined) {
    const key = (r.originalTitle || r.title).toLowerCase().replace(/\s+/g, '');
    if (!seenTitles.has(key)) {
      seenTitles.add(key);
      deduped.push(r);
    }
  }

  deduped.sort((a, b) => {
    if (b.expiringMatchedCount !== a.expiringMatchedCount) {
      return b.expiringMatchedCount - a.expiringMatchedCount;
    }
    if (b.matchedInventoryCount !== a.matchedInventoryCount) {
      return b.matchedInventoryCount - a.matchedInventoryCount;
    }
    return a.missingCoreCount - b.missingCoreCount;
  });

  const topRecipes = deduped.slice(0, 14);

  // Translate recipes to app display language (in-memory cached, bounded concurrency of 3)
  const translatedRecipes: RecipeResult[] = [];
  for (let i = 0; i < topRecipes.length; i += 3) {
    const batch = topRecipes.slice(i, i + 3);
    const done = await Promise.all(
      batch.map((r) => translateRecipeToAppLanguage(r, targetLanguage)),
    );
    translatedRecipes.push(...done);
  }

  const sourcesUsed = Array.from(
    new Set(translatedRecipes.map((r) => r.sourceName)),
  );

  const payload: RecipeSearchResponse = {
    recipes: translatedRecipes,
    searchedTermsJa,
    searchedTermsEn,
    sourcesUsed,
    targetLanguage,
    cached: false,
  };

  RECIPE_CACHE.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, payload });
  return payload;
}
