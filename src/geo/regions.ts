export const CONTINENTS = [
  '亚洲',
  '欧洲',
  '非洲',
  '北美洲',
  '南美洲',
  '大洋洲',
  '南极洲',
  '其他',
] as const;

export type Continent = (typeof CONTINENTS)[number];

/** Chinese country / polity label → continent. Covers common primary segments in attractions.countries_zh. */
export const COUNTRY_TO_CONTINENT: Record<string, Continent> = {
  // Asia
  中华人民共和国: '亚洲',
  中国: '亚洲',
  中华民国: '亚洲',
  日本: '亚洲',
  大韩民国: '亚洲',
  韩国: '亚洲',
  朝鲜民主主义人民共和国: '亚洲',
  朝鲜: '亚洲',
  印度: '亚洲',
  印度尼西亚: '亚洲',
  泰国: '亚洲',
  越南: '亚洲',
  柬埔寨: '亚洲',
  马来西亚: '亚洲',
  新加坡: '亚洲',
  菲律宾: '亚洲',
  缅甸: '亚洲',
  老挝: '亚洲',
  以色列: '亚洲',
  伊朗: '亚洲',
  伊拉克: '亚洲',
  叙利亚: '亚洲',
  约旦: '亚洲',
  黎巴嫩: '亚洲',
  巴勒斯坦: '亚洲',
  沙特阿拉伯: '亚洲',
  阿联酋: '亚洲',
  卡塔尔: '亚洲',
  科威特: '亚洲',
  阿曼: '亚洲',
  也门: '亚洲',
  土耳其: '亚洲',
  格鲁吉亚: '亚洲',
  亚美尼亚: '亚洲',
  阿塞拜疆: '亚洲',
  哈萨克斯坦: '亚洲',
  乌兹别克斯坦: '亚洲',
  吉尔吉斯斯坦: '亚洲',
  塔吉克斯坦: '亚洲',
  土库曼斯坦: '亚洲',
  巴基斯坦: '亚洲',
  阿富汗: '亚洲',
  孟加拉国: '亚洲',
  斯里兰卡: '亚洲',
  尼泊尔: '亚洲',
  不丹: '亚洲',
  蒙古: '亚洲',
  蒙古国: '亚洲',
  // Europe
  意大利: '欧洲',
  德国: '欧洲',
  英国: '欧洲',
  法国: '欧洲',
  波兰: '欧洲',
  西班牙: '欧洲',
  希腊: '欧洲',
  俄罗斯: '欧洲',
  乌克兰: '欧洲',
  瑞典: '欧洲',
  奥地利: '欧洲',
  荷兰: '欧洲',
  芬兰: '欧洲',
  比利时: '欧洲',
  捷克: '欧洲',
  挪威: '欧洲',
  瑞士: '欧洲',
  葡萄牙: '欧洲',
  斯洛伐克: '欧洲',
  丹麦: '欧洲',
  克罗地亚: '欧洲',
  保加利亚: '欧洲',
  匈牙利: '欧洲',
  爱尔兰: '欧洲',
  罗马尼亚: '欧洲',
  立陶宛: '欧洲',
  塞尔维亚: '欧洲',
  拉脱维亚: '欧洲',
  阿尔巴尼亚: '欧洲',
  白俄罗斯: '欧洲',
  斯洛文尼亚: '欧洲',
  爱沙尼亚: '欧洲',
  冰岛: '欧洲',
  卢森堡: '欧洲',
  马耳他: '欧洲',
  塞浦路斯: '欧洲',
  北马其顿: '欧洲',
  波黑: '欧洲',
  波斯尼亚和黑塞哥维那: '欧洲',
  黑山: '欧洲',
  摩尔多瓦: '欧洲',
  梵蒂冈: '欧洲',
  摩纳哥: '欧洲',
  圣马力诺: '欧洲',
  安道尔: '欧洲',
  列支敦士登: '欧洲',
  // Africa
  埃及: '非洲',
  南非: '非洲',
  肯尼亚: '非洲',
  坦桑尼亚: '非洲',
  摩洛哥: '非洲',
  突尼斯: '非洲',
  埃塞俄比亚: '非洲',
  尼日利亚: '非洲',
  加纳: '非洲',
  塞内加尔: '非洲',
  阿尔及利亚: '非洲',
  利比亚: '非洲',
  苏丹: '非洲',
  乌干达: '非洲',
  卢旺达: '非洲',
  津巴布韦: '非洲',
  纳米比亚: '非洲',
  博茨瓦纳: '非洲',
  马达加斯加: '非洲',
  毛里求斯: '非洲',
  // North America
  美国: '北美洲',
  加拿大: '北美洲',
  墨西哥: '北美洲',
  危地马拉: '北美洲',
  古巴: '北美洲',
  哥斯达黎加: '北美洲',
  巴拿马: '北美洲',
  牙买加: '北美洲',
  多米尼加: '北美洲',
  海地: '北美洲',
  洪都拉斯: '北美洲',
  尼加拉瓜: '北美洲',
  萨尔瓦多: '北美洲',
  伯利兹: '北美洲',
  特立尼达和多巴哥: '北美洲',
  // South America
  巴西: '南美洲',
  阿根廷: '南美洲',
  秘鲁: '南美洲',
  智利: '南美洲',
  哥伦比亚: '南美洲',
  委内瑞拉: '南美洲',
  厄瓜多尔: '南美洲',
  玻利维亚: '南美洲',
  乌拉圭: '南美洲',
  巴拉圭: '南美洲',
  // Oceania
  澳大利亚: '大洋洲',
  新西兰: '大洋洲',
  斐济: '大洋洲',
  巴布亚新几内亚: '大洋洲',
  // Antarctica
  南极洲: '南极洲',
};

export function primaryCountry(countriesZh: string | null | undefined): string | null {
  if (countriesZh == null) return null;
  const text = String(countriesZh).trim();
  if (!text) return null;
  const first = text.split('|')[0]?.trim() || '';
  return first || null;
}

export function continentOfCountry(country: string | null | undefined): Continent {
  if (!country) return '其他';
  return COUNTRY_TO_CONTINENT[country] || '其他';
}

export function countriesInContinent(continent: string): string[] {
  if (continent === '其他') return [];
  return Object.entries(COUNTRY_TO_CONTINENT)
    .filter(([, c]) => c === continent)
    .map(([country]) => country)
    .sort((a, b) => a.localeCompare(b, 'zh'));
}

export function allMappedCountries(): string[] {
  return Object.keys(COUNTRY_TO_CONTINENT);
}

export function isKnownContinent(value: string): value is Continent {
  return (CONTINENTS as readonly string[]).includes(value);
}
