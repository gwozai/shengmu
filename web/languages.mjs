// TinyASR file decoders, grouped by language pack. The two Bengali
// decoders have distinct menu IDs but both accept the native code "bn".
export const groups = [
  ['常用语言', {
    'zh': {'zh-Hans':'中文（简体）', 'zh-Hant':'中文（繁体）'},
    'yue': {yue:'粤语'},
    'en-ru-uk': {en:'英语', ru:'俄语', uk:'乌克兰语'},
    'ja': {ja:'日语（标准）', 'ja-Hira':'日语（平假名）', 'ja-Kana':'日语（片假名）'},
    'ko': {ko:'韩语'},
    'fr-de': {fr:'法语', de:'德语'},
    'en-es-it-pt': {es:'西班牙语', it:'意大利语', pt:'葡萄牙语'}
  }],
  ['东南亚', {
    'vi': {vi:'越南语'},
    'th-lo': {th:'泰语', lo:'老挝语'},
    'id-ms': {id:'印尼语', ms:'马来语'},
    'en-km': {km:'高棉语'},
    'my': {my:'缅甸语'}
  }],
  ['南亚', {
    'hi-mr-ur': {hi:'印地语', 'hi-Deva':'印地语（天城文）', mr:'马拉地语', 'mr-Deva':'马拉地语（天城文）', ur:'乌尔都语'},
    'bn': {bn:'孟加拉语（独立包）'},
    'gu-bn-pa-si-or-as': {gu:'古吉拉特语', 'bn-multi':'孟加拉语（多语包）', pa:'旁遮普语', si:'僧伽罗语', or:'奥里亚语', as:'阿萨姆语'},
    'ta-te-kn-ml': {ta:'泰米尔语', te:'泰卢固语', kn:'卡纳达语', ml:'马拉雅拉姆语'}
  }],
  ['阿拉伯语', {
    'ar': {
      ar:'阿拉伯语（标准）', 'ar-EG':'阿拉伯语（埃及）', 'ar-Levantine':'阿拉伯语（黎凡特）',
      'ar-Gulf':'阿拉伯语（海湾）', 'ar-IQ':'阿拉伯语（伊拉克）', 'ar-MA':'阿拉伯语（摩洛哥）',
      'ar-DZ':'阿拉伯语（阿尔及利亚）', 'ar-TN':'阿拉伯语（突尼斯）', 'ar-LY':'阿拉伯语（利比亚）',
      'ar-SD':'阿拉伯语（苏丹）', 'ar-YE':'阿拉伯语（也门）', 'ar-MR':'阿拉伯语（毛里塔尼亚）'
    }
  }],
  ['西亚与非洲', {
    'fa': {fa:'波斯语'},
    'he': {he:'希伯来语'},
    'ku': {'ku-Kurmanji':'库尔德语（库尔曼吉）', 'ku-Sorani':'库尔德语（索拉尼）'},
    'tr-az': {tr:'土耳其语', az:'阿塞拜疆语'},
    'ka-hy': {ka:'格鲁吉亚语', hy:'亚美尼亚语'},
    'am': {am:'阿姆哈拉语'}
  }],
  ['中亚及周边', {
    'uz': {'uz-Latn':'乌兹别克语（拉丁）', 'uz-Latin-Russian':'乌兹别克语（拉丁及俄语）', 'uz-Cyrl':'乌兹别克语（西里尔）'},
    'kk-ky': {kk:'哈萨克语', ky:'吉尔吉斯语'},
    'mn': {mn:'蒙古语'},
    'tg': {tg:'塔吉克语'},
    'tk': {tk:'土库曼语'},
    'tt-ba': {tt:'鞑靼语', ba:'巴什基尔语'}
  }],
  ['欧洲及南非', {
    'nl-sv-no-da-is-af': {nl:'荷兰语', sv:'瑞典语', 'no-Bokmål':'挪威语（书面挪威语）', 'no-Nynorsk':'挪威语（新挪威语）', da:'丹麦语', is:'冰岛语', af:'南非荷兰语'},
    'pl-cs-sk': {pl:'波兰语', cs:'捷克语', sk:'斯洛伐克语'},
    'bg-sr-hr-bs-sl-mk': {bg:'保加利亚语', sr:'塞尔维亚语（西里尔）', sr_latn:'塞尔维亚语（拉丁）', hr:'克罗地亚语', bs:'波斯尼亚语', sl:'斯洛文尼亚语', mk:'马其顿语'},
    'hu-fi-et': {hu:'匈牙利语', fi:'芬兰语', et:'爱沙尼亚语'},
    'ro-sq': {ro:'罗马尼亚语', sq:'阿尔巴尼亚语'},
    'el': {el:'希腊语'},
    'lt-lv': {lt:'立陶宛语', lv:'拉脱维亚语'},
    'be': {be:'白俄罗斯语'}
  }]
];

export const languages = new Map();
for (const [group, packs] of groups) {
  for (const [pack, options] of Object.entries(packs)) {
    for (const [id, label] of Object.entries(options)) {
      languages.set(id, {group, label, file: pack + '.tzf.gz', code: id === 'bn-multi' ? 'bn' : id});
    }
  }
}

// Speech alone cannot distinguish writing systems.
export function detectedOption(code) {
  const defaults = new Map([['zh','zh-Hans'], ['no','no-Bokmål'], ['uz','uz-Latn']]);
  const id = defaults.get(code) || code;
  return languages.has(id) ? id : null;
}
