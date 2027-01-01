import React, { useState } from 'react';

export type ItemVisualKey =
  | 'milk'
  | 'produce'
  | 'meat'
  | 'detergent'
  | 'paper'
  | 'misc'
  | 'egg'
  | 'sweet'
  | 'bread'
  | 'rice'
  | 'drink'
  | 'frozen'
  | 'clothing'
  | 'dining'
  | 'travel'
  | 'medical';

const GENERATED_ICON_URLS: Partial<Record<ItemVisualKey, string>> = {
  produce: '/src/assets/images/icon_food_produce_1795857303893.jpg',
  meat: '/src/assets/images/icon_food_meat_1795857304266.jpg',
  milk: '/src/assets/images/icon_food_milk_1795857304581.jpg',
  detergent: '/src/assets/images/icon_daily_detergent_1795857305360.jpg',
  paper: '/src/assets/images/icon_daily_paper_1795857305807.jpg',
  misc: '/src/assets/images/icon_misc_goods_1795857306238.jpg',
};

export function resolveItemVisualKey(params: {
  name?: string;
  categoryName?: string;
  categoryKind?: string;
  subcategory?: string;
}): ItemVisualKey {
  const name = (params.name || '').toLowerCase();
  const sub = (params.subcategory || '').toLowerCase();
  const cat = (params.categoryName || '').toLowerCase();
  const kind = (params.categoryKind || '').toLowerCase();
  const full = `${name} ${sub} ${cat}`;

  // 1. Specific item keywords (highest priority)
  if (/たまご|卵|玉子|egg/.test(name)) return 'egg';
  if (/牛乳|ミルク|豆乳|ヨーグルト|チーズ|バター|生クリーム|milk/.test(name)) {
    return 'milk';
  }
  if (/プリン|ケーキ|チョコ|クッキー|アイス|スイーツ|お菓子|スナック/.test(name)) {
    return 'sweet';
  }
  if (/パン|食パン|クロワッサン|ベーグル|バゲット|bread/.test(name)) {
    return 'bread';
  }
  if (
    /キャベツ|レタス|トマト|きゅうり|にんじん|人参|玉ねぎ|たまねぎ|じゃがいも|ねぎ|ほうれん草|小松菜|ブロッコリー|もやし|きのこ|りんご|バナナ|みかん|いちご|野菜|サラダ|フルーツ/.test(
      name,
    )
  ) {
    return 'produce';
  }
  if (
    /豚|牛肉|鶏|もも肉|むね肉|ひき肉|ミンチ|ベーコン|ハム|ソーセージ|ウインナー|鮭|サーモン|さば|鯖|まぐろ|刺身|魚|えび|肉/.test(
      name,
    )
  ) {
    return 'meat';
  }
  if (
    /米|お米|ごはん|ご飯|パスタ|スパゲティ|麺|うどん|そば|ラーメン|醤油|しょうゆ|みそ|味噌|塩|砂糖|油|オリーブオイル|調味料|マヨネーズ|ケチャップ|だし/.test(
      name,
    )
  ) {
    return 'rice';
  }
  if (/お茶|緑茶|水|ミネラル|コーヒー|珈琲|紅茶|ジュース|ビール|ワイン|酒|飲料/.test(name)) {
    return 'drink';
  }
  if (
    /トイレット|ティッシュ|ペーパー|おむつ|マスク|ウェット|綿棒|コットン|ナプキン/.test(
      name,
    )
  ) {
    return 'paper';
  }
  if (
    /洗剤|ソープ|石鹸|石けん|シャンプー|コンディショナー|リンス|ボディ|柔軟剤|漂白|ハイター|スポンジ|歯磨き|歯ブラシ|クレンザー|掃除|ラップ|アルミホイル|ゴミ袋|ごみ袋/.test(
      name,
    )
  ) {
    return 'detergent';
  }
  if (/シャツ|インナー|アウター|パンツ|靴下|ソックス|下着|ニット|服|パーカー|コート|ジャケット/.test(name)) {
    return 'clothing';
  }
  if (/薬|風邪|絆創膏|ばんそうこう|サプリ|マスク|医療|湿布|目薬/.test(name)) {
    return 'medical';
  }
  if (/土産|おみやげ|マグネット|キーホルダー|旅行|ハワイ/.test(name)) {
    return 'travel';
  }
  if (/ランチ|ディナー|セット|定食|居酒屋|カフェ|レストラン|弁当|外食|トラットリア/.test(name)) {
    return 'dining';
  }
  if (/マグ|カップ|ポーチ|文具|ペン|ノート|ハサミ|電池|収納|雑貨|タオル|傘/.test(name)) {
    return 'misc';
  }

  // 2. Subcategory & Category fallback
  if (/乳製品|卵/.test(full)) return 'milk';
  if (/野菜/.test(full)) return 'produce';
  if (/肉|魚/.test(full)) return 'meat';
  if (/冷凍/.test(full)) return 'frozen';
  if (/パン|菓子/.test(full)) return 'bread';
  if (/調味料|乾物/.test(full)) return 'rice';
  if (/飲料/.test(full)) return 'drink';
  if (/紙類|衛生/.test(full)) return 'paper';
  if (/洗剤|掃除|バス|トイレ|キッチン/.test(full)) return 'detergent';
  if (/衣類|トップス|ボトムス|下着|靴下|アウター/.test(full) || kind === 'clothing') {
    return 'clothing';
  }
  if (/外食|レストラン|カフェ|居酒屋|ファストフード/.test(full)) return 'dining';
  if (/旅行|お土産|観光/.test(full)) return 'travel';
  if (/医療|ケア/.test(full)) return 'medical';
  if (/雑貨|小物|趣味|その他/.test(full)) return 'misc';

  // 3. Kind fallback
  if (kind === 'daily') return 'detergent';
  if (kind === 'food') return 'produce';
  return 'misc';
}

function renderCustomSvg(key: ItemVisualKey): React.ReactNode {
  switch (key) {
    case 'egg':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#FFFBEB" />
          <path
            d="M8 29c0-2 1.6-3.5 3.6-3.5h24.8c2 0 3.6 1.5 3.6 3.5v6.5c0 2.5-2 4.5-4.5 4.5h-23C10 40 8 38 8 35.5V29Z"
            fill="#E2E8F0"
            stroke="#334155"
            strokeWidth="1.8"
          />
          <ellipse cx="16.5" cy="22" rx="6.2" ry="8.2" fill="#FDBA74" stroke="#334155" strokeWidth="1.8" />
          <ellipse cx="24" cy="20.5" rx="6.2" ry="8.5" fill="#FEF3C7" stroke="#334155" strokeWidth="1.8" />
          <ellipse cx="31.5" cy="22" rx="6.2" ry="8.2" fill="#FDBA74" stroke="#334155" strokeWidth="1.8" />
          <path d="M10 31.5h28" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'sweet':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#FFF7ED" />
          <ellipse cx="24" cy="36.5" rx="15" ry="4" fill="#E2E8F0" stroke="#334155" strokeWidth="1.6" />
          <path
            d="M15 20.5c.6-3.2 2.4-5.5 9-5.5s8.4 2.3 9 5.5l2.5 13c.2 1.4-.9 2.5-2.3 2.5H14.8c-1.4 0-2.5-1.1-2.3-2.5l2.5-13Z"
            fill="#FDE047"
            stroke="#334155"
            strokeWidth="1.8"
          />
          <path
            d="M15.4 20.2c1-3.3 3-5.2 8.6-5.2s7.6 1.9 8.6 5.2c-1.8 1.5-4.3 1-5.8 2.2-1.6 1.2-4 1.2-5.6 0-1.5-1.2-4-.7-5.8-2.2Z"
            fill="#92400E"
            stroke="#334155"
            strokeWidth="1.6"
          />
        </svg>
      );
    case 'bread':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#FEFCE8" />
          <path
            d="M13 19c-2.8 0-4.5-2.1-4.5-4.4C8.5 11.4 13.5 9 24 9s15.5 2.4 15.5 5.6c0 2.3-1.7 4.4-4.5 4.4v16.5c0 2-1.5 3.5-3.5 3.5H16.5c-2 0-3.5-1.5-3.5-3.5V19Z"
            fill="#D97706"
            stroke="#334155"
            strokeWidth="1.8"
          />
          <path
            d="M16 19.5c-1.5 0-3-1-3-2.7 0-2.2 4.2-4.3 11-4.3s11 2.1 11 4.3c0 1.7-1.5 2.7-3 2.7v14.8c0 1-.8 1.7-1.8 1.7H17.8c-1 0-1.8-.7-1.8-1.7V19.5Z"
            fill="#FEF3C7"
          />
        </svg>
      );
    case 'rice':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#F8FAFC" />
          <path
            d="M12 24c0-5.5 5.4-9.5 12-9.5s12 4 12 9.5H12Z"
            fill="#FFFFFF"
            stroke="#334155"
            strokeWidth="1.8"
          />
          <path
            d="M9.5 24h29c0 7.5-5 12.5-14.5 12.5S9.5 31.5 9.5 24Z"
            fill="#0F766E"
            stroke="#334155"
            strokeWidth="1.8"
          />
          <path d="M18 36.5h12l-1 3H19l-1-3Z" fill="#115E59" stroke="#334155" strokeWidth="1.6" />
          <circle cx="20" cy="20" r="1" fill="#94A3B8" />
          <circle cx="25" cy="18.5" r="1" fill="#94A3B8" />
          <circle cx="28.5" cy="21" r="1" fill="#94A3B8" />
        </svg>
      );
    case 'drink':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#F0F9FF" />
          <rect x="19" y="8" width="10" height="4" rx="1.5" fill="#0284C7" stroke="#334155" strokeWidth="1.6" />
          <path
            d="M20 12h8l3 6.5V37c0 1.7-1.3 3-3 3h-8c-1.7 0-3-1.3-3-3V18.5L20 12Z"
            fill="#BAE6FD"
            stroke="#334155"
            strokeWidth="1.8"
          />
          <rect x="17" y="22" width="14" height="9" fill="#0EA5E9" stroke="#334155" strokeWidth="1.4" />
        </svg>
      );
    case 'frozen':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#ECFEFF" />
          <rect x="10" y="13" width="28" height="22" rx="4" fill="#CFFAFE" stroke="#0E7490" strokeWidth="1.8" />
          <path
            d="M24 16v16M17 20l14 8M31 20l-14 8"
            stroke="#0284C7"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'clothing':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#EEF2FF" />
          <path
            d="M17 11l-8 5.5 3.2 7.5 4.3-2V38h15V22l4.3 2 3.2-7.5-8-5.5c-1.4 2.2-4 3.5-7 3.5S18.4 13.2 17 11Z"
            fill="#818CF8"
            stroke="#334155"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M18.5 11.5c1.3 2 3.2 3 5.5 3s4.2-1 5.5-3" stroke="#334155" strokeWidth="1.6" fill="none" />
        </svg>
      );
    case 'dining':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#FFF7ED" />
          <circle cx="24" cy="24" r="12" fill="#FFFFFF" stroke="#334155" strokeWidth="1.8" />
          <circle cx="24" cy="24" r="7.5" fill="#FDBA74" stroke="#EA580C" strokeWidth="1.4" />
          <path d="M9 14v9M7 14v5c0 1.5 1 2.5 2 2.5s2-1 2-2.5v-5M9 23v12" stroke="#334155" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M39 14v21M39 14c2 0 3 2.5 3 6s-1 4-3 4" stroke="#334155" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        </svg>
      );
    case 'travel':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#FDF2F8" />
          <rect x="11" y="18" width="26" height="20" rx="3" fill="#F9A8D4" stroke="#334155" strokeWidth="1.8" />
          <rect x="9.5" y="14" width="29" height="6" rx="2" fill="#F472B6" stroke="#334155" strokeWidth="1.8" />
          <path d="M24 14v24" stroke="#FFFFFF" strokeWidth="3" />
          <path d="M24 14c-2.5-4.5-7-4-7-1.5s4.5 1.5 7 1.5Zm0 0c2.5-4.5 7-4 7-1.5s-4.5 1.5-7 1.5Z" fill="#EC4899" stroke="#334155" strokeWidth="1.5" />
        </svg>
      );
    case 'medical':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#FFF1F2" />
          <rect x="9" y="15" width="30" height="22" rx="4" fill="#FFFFFF" stroke="#334155" strokeWidth="1.8" />
          <path d="M18 15v-3c0-1.1.9-2 2-2h8c1.1 0 2 .9 2 2v3" stroke="#334155" strokeWidth="1.8" fill="none" />
          <path d="M24 20v12M18 26h12" stroke="#E11D48" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );
    case 'milk':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#EFF6FF" />
          <path d="M16 14l4-5h8l4 5v24H16V14Z" fill="#FFFFFF" stroke="#1E3A8A" strokeWidth="1.8" />
          <path d="M16 14h16v6H16zM16 30h16v8H16z" fill="#3B82F6" />
        </svg>
      );
    case 'meat':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#FFF1F2" />
          <ellipse cx="24" cy="24" rx="14" ry="10" fill="#FDA4AF" stroke="#334155" strokeWidth="1.8" />
          <ellipse cx="22" cy="24" rx="8" ry="5" fill="#FFE4E6" />
        </svg>
      );
    case 'detergent':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#F0FDFA" />
          <path d="M24 9v5M21 9h7" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
          <rect x="16" y="15" width="16" height="24" rx="4" fill="#5EEAD4" stroke="#334155" strokeWidth="1.8" />
        </svg>
      );
    case 'paper':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#F8FAFC" />
          <rect x="14" y="13" width="20" height="22" rx="4" fill="#FFFFFF" stroke="#334155" strokeWidth="1.8" />
          <ellipse cx="24" cy="17" rx="10" ry="3.5" fill="#F1F5F9" stroke="#334155" strokeWidth="1.6" />
          <ellipse cx="24" cy="17" rx="3" ry="1.2" fill="#94A3B8" />
        </svg>
      );
    case 'produce':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#F0FDF4" />
          <circle cx="24" cy="26" r="11" fill="#86EFAC" stroke="#166534" strokeWidth="1.8" />
          <path d="M24 15c0-3 3-5 6-5" stroke="#166534" strokeWidth="2" strokeLinecap="round" fill="none" />
        </svg>
      );
    case 'misc':
    default:
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill="#F8FAFC" />
          <rect x="13" y="16" width="16" height="19" rx="3" fill="#E7D3B8" stroke="#334155" strokeWidth="1.8" />
          <path d="M29 20h4c2 0 3.5 1.5 3.5 3.5S35 27 33 27h-4" stroke="#334155" strokeWidth="1.8" fill="none" />
        </svg>
      );
  }
}

interface ItemIconProps {
  name?: string;
  categoryName?: string;
  categoryKind?: string;
  subcategory?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-9 h-9 rounded-xl',
  md: 'w-11 h-11 rounded-xl',
  lg: 'w-12 h-12 rounded-2xl',
};

export const ItemIcon: React.FC<ItemIconProps> = ({
  name,
  categoryName,
  categoryKind,
  subcategory,
  size = 'md',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const visualKey = resolveItemVisualKey({
    name,
    categoryName,
    categoryKind,
    subcategory,
  });
  const generatedSrc = GENERATED_ICON_URLS[visualKey];

  return (
    <div
      className={`${SIZE_CLASSES[size]} bg-[#F8FAFC] border border-slate-200/90 overflow-hidden shrink-0 flex items-center justify-center ${className}`}
    >
      {generatedSrc && !imgFailed ? (
        <img
          src={generatedSrc}
          alt={name || categoryName || '品目アイコン'}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover scale-125"
        />
      ) : (
        renderCustomSvg(visualKey)
      )}
    </div>
  );
};
