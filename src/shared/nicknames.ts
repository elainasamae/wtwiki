// Names players use for vehicles and the site does not: 艾布拉姆斯 for the M1, 雄猫 for the F-14. Taken from the assistant's
// table (_CALLED in services/chat/chat_server.py); a new nickname is a new row in both.
// Chinese names, English names, then the unit ids they stand for.
import { searchKey, searchMatcher } from './search-key';

const ROWS: readonly (readonly [string, string, string])[] = [
  ['布雷德利|布莱德利|布拉德利', 'bradley', 'us_m3(?:a3)?_bradley'],
  ['谢尔曼|谢馒头', 'sherman', '(?:us|cn|fr|it|jp|ussr)_m4(?:a\\d)?_\\w*|\\w*(?<!forrest)sherman(?!class)\\w*'],
  ['艾布拉姆斯|艾布拉姆|艾布兰|艾布', 'abrams', '\\w+_abrams\\w*|us_m1a1_hc_usmc\\w*|cn_m1a2t'],
  ['潘兴', 'pershing', '\\w+_m26(?:a1|e1)?_pershing|us_m26_t99|it_m26_ariete'],
  ['超级潘兴', 'super pershing', 'us_t26e4_superpershing'],
  ['巴顿', 'patton', '\\w+_m4[678]\\w*patton\\w*|germ_mkpz_(?:m47|m48\\w*|super_m48)|it_m47_105|us_m60\\w*'],
  ['霞飞', 'chaffee', '\\w+_m24_chaffee\\w*'],
  ['沃克猛犬|沃克斗牛犬|华克猛犬|斗牛犬', 'walker bulldog|bulldog', '\\w+_m41(?:_a3)?_walker_bulldog|germ_le_kpz_m41'],
  ['杰克逊', 'jackson', '(?:us|cn|it|jp|fr)_m36\\w*'],
  ['狼獾', 'wolverine', '(?:us|cn|fr)_m10'],
  ['地狱猫', 'hellcat', '\\w+_m18_\\w*hellcat\\w*|f6f\\S*|hellcat_fmk1'],
  ['灰狗', 'greyhound', '\\w+_m8_greyhound'],
  ['谢里登|谢里顿', 'sheridan', 'us_m551\\w*'],
  ['星舰', 'starship', 'us_m60a2'],
  ['巨无霸|突击谢尔曼', 'jumbo', '\\w+_m4a3e2\\w*'],
  ['蝗虫', 'locust', 'us_m22_locust'],
  ['清道夫|除尘者', 'duster', '\\w+_m42_duster'],
  ['火神|伏尔康', 'vulcan', '\\w+_m163_vulcan'],
  ['小槲树|小檞树', 'chaparral', '\\w+_mim_72_chaparral'],
  ['蝎式', 'scorpion', 'us_m56_scorpion|f-89\\S*'],
  ['斯特赖克|斯崔克|史崔克|史赛克|斯特瑞克', 'stryker', 'us_m1(?:128|134|296)\\w*'],
  ['约克中士|中士约克', 'sergeant york|sgt york', 'us_m247'],
  ['卡利欧佩|卡利欧普|管风琴谢尔曼', '', 'us_m4_sherman_calliope'],
  ['李将军', '', 'us_m3_lee|ussr_m3c'],
  ['m3李', '', 'us_m3_lee'],
  ['斯图亚特|斯图尔特|史都华', 'stuart', '\\w*stuart\\w*'],
  ['黑豹', 'panther', 'germ_pzkpfw_v_ausf_\\w+_panther|germ_panther_ii|fr_pzkpfw_v_panther_dauphine'],
  ['虎1|虎i|虎一', 'tiger i|tiger 1|tiger', 'germ_pzkpfw_vi_ausf_(?:h1|e)_tiger\\w*'],
  ['虎2|虎ii|虎二|国王虎|皇家虎', 'king tiger|royal tiger|tiger 2|tiger ii', 'germ_pzkpfw_vi_ausf_b\\w*'],
  ['追猎者', 'hetzer', 'germ_jgdpz_38t'],
  ['猎黑豹', '', 'germ_panzerjager_panther\\w*|germ_panzerbefelhswagen_jagdpanther'],
  ['老鼠', '', 'germ_pzkpfw_maus'],
  ['突虎|强虎', 'sturmtiger', 'germ_sturmmorser_sturmtiger'],
  ['费迪南', '', 'germ_panzerjager_tiger_p_ferdinand'],
  ['三突', 'stug', '\\w+_stug_iii\\w*'],
  ['斯大林', '', 'ussr_is_\\w+'],
  ['斯大林2', '', 'ussr_is_2_\\w+'],
  ['斯大林3', '', 'ussr_is_3'],
  ['喀秋莎', 'katyusha', 'ussr_bm_(?:8_24|13n|31_12)'],
  ['石勒喀|石勒卡|希洛卡', 'shilka', '\\w+_zsu_23_4\\w*'],
  ['叶尼塞', 'yenisei|yenisey', 'ussr_zsu_37_2'],
  ['通古斯卡|通古斯', 'tunguska', 'ussr_zprk_2s6\\w*'],
  ['山毛榉', 'buk', 'ussr_buk\\w*'],
  ['终结者', 'terminator', 'ussr_bmpt\\w*'],
  ['章鱼', 'sprut', 'ussr_2s25\\w*'],
  ['阿基里斯', '', 'uk_17_pdr_m10_achilles\\w*'],
  ['玛蒂达|马蒂尔达', '', '\\w*matilda\\w*'],
  ['瓦伦泰|瓦伦坦', '', '\\w+_valentine_mk_\\w+'],
  ['黑王子', '', 'uk_a_43_black_prince'],
  ['陆龟', '', 'uk_a39_tortoise'],
  ['奇哈', '', '\\w+_type_97_(?:chi_ha|kai\\w*)'],
  ['奇努|奇奴', '', 'jp_type_3_chi_nu\\w*'],
  ['奇托', '', 'jp_type_4_chi_to\\w*'],
  ['奇利|奇里', '', 'jp_type_5_chi_ri'],
  ['奇黑|奇海', '', 'jp_type_1_chi_he\\w*'],
  ['s坦克|s坦|s型坦克', 's-tank', 'sw_strv_103\\w*'],
  ['纳美尔', 'namer', 'il_namer\\w*'],
  ['雄猫', 'tomcat', 'f_14\\w*'],
  ['战隼', '', 'f_16\\w*|f_15a_iaf|f_15c_baz_msip'],
  ['', 'fighting falcon|viper', 'f_16\\w*'],
  ['攻击鹰', 'strike eagle', 'f_15[ei]\\w*'],
  ['大黄蜂', 'hornet', 'fa_18\\w*|hornet_mk\\d'],
  ['超级大黄蜂|超级虫', 'super hornet', 'fa_18[ef]\\w*'],
  ['鬼怪|鬼怪ii|鬼怪2', 'phantom|phantom ii', 'f[-_]4[cefjkms]\\S*'],
  ['闪电ii|闪电2|闪电二', 'lightning ii', 'f_35\\w*'],
  ['疣猪|大炮鸟', 'warthog', 'a_10[ac]\\w*'],
  ['星战士|星式', 'starfighter', 'f-104\\S*'],
  ['佩刀|军刀', 'sabre|saber', 'f-86\\S*|f_86\\S*'],
  ['超级佩刀', 'super sabre|super saber', 'f[-_]100\\S*'],
  ['雷公', 'thunderchief', 'f-105\\S*'],
  ['射星', 'shooting star', 'f-80\\S*'],
  ['雷电喷气', 'thunderjet', 'f-84[bg]\\S*'],
  ['雷闪', 'thunderstreak', 'f-84f\\S*'],
  ['虎鲨', 'tigershark', 'f_20\\w*'],
  ['入侵者', 'intruder', 'a_6e\\w*'],
  ['天鹰', 'skyhawk', 'a_4\\w*'],
  ['野马', 'mustang', 'p-51\\S*'],
  ['雷霆|大奶瓶', 'thunderbolt', 'p-47\\S*|thunderbolt_mk1'],
  ['战斧|战鹰', 'warhawk', 'p-40\\S*'],
  ['空中眼镜蛇', 'airacobra', 'p-39\\S*|p-400'],
  ['眼镜王蛇', 'kingcobra', 'p-63\\S*'],
  ['黑寡妇', 'black widow', 'p-61\\S*'],
  ['海盗', 'corsair', 'f4u\\S*|corsair\\S*'],
  ['海盗ii|海盗2|海盗二', 'corsair ii', 'a_7\\w*'],
  ['野猫', 'wildcat', 'f4f-\\S*'],
  ['虎猫', 'tigercat', 'f7f\\d'],
  ['水牛', 'buffalo', 'f2a-\\S*|\\S*buffalo\\S*'],
  ['地狱俯冲者', 'helldiver', 'sb2c\\w*'],
  ['无畏式', 'dauntless', 'sbd\\S*'],
  ['天袭者|空中袭击者', 'skyraider', 'douglas_a\\w*'],
  ['十字军战士', '', 'f8u-2|f-8e\\S*'],
  ['夜鹰', 'nighthawk', 'f_117\\w*'],
  ['土豚', 'aardvark', 'f_111\\w*'],
  ['飞行堡垒|空中堡垒', 'flying fortress', 'b-17\\S*'],
  ['超级堡垒|超级空中堡垒', 'superfortress', 'b-29'],
  ['同温层堡垒', 'stratofortress', 'b_52\\w*'],
  ['解放者', 'liberator', 'b_24\\w*'],
  ['米切尔', 'mitchell', 's?b_25\\w*'],
  ['侧卫', 'flanker', 'su_(?:27|30|33|34|35)\\w*|j_1[156]\\w*'],
  ['支点', 'fulcrum', 'mig_(?:29|35)\\w*'],
  ['农夫', 'farmer', 'mig-19\\S*'],
  ['鱼窝', 'fishbed', 'mig[-_]21\\S*'],
  ['鞭挞者', 'flogger', 'mig_2[37]\\w*'],
  ['狐蝠', 'foxbat', 'mig_25\\w*'],
  ['蛙足', 'frogfoot', 'su_25\\w*'],
  ['击剑手', 'fencer', 'su_24\\w*'],
  ['鸭嘴兽', 'fullback', 'su_34\\w*'],
  ['装配匠', 'fitter', 'su[-_](?:7|17|22)\\w*'],
  ['柴捆', '', 'mig-15\\S*'],
  ['壁画', '', 'mig-17\\S*'],
  ['黑死神', '', 'il[-_]2(?!8)\\S*'],
  ['鹰狮', 'gripen', 'saab_jas39\\w*'],
  ['维根', 'viggen', 'saab_(?:aj|ja|ajs)37\\w*'],
  ['德拉肯|龙式', 'draken', 'saab_(?:j35|f35)\\w*'],
  ['枭龙', '', 'jf_17\\w*'],
  ['猛龙', '', 'j_10\\w*'],
  ['飞豹', '', 'jh_7\\w*'],
  ['飞鲨', '', 'j_15\\w*'],
  ['鹘鹰', '', 'j_35\\w*'],
  ['斯图卡', 'stuka', 'ju-87\\S*'],
  ['食蚁兽', '', 'do_335\\w*'],
  ['蚊式', 'mosquito', 'mosquito\\w*'],
  ['鹞式', 'harrier', 'av_8\\w*|harrier\\w*'],
  ['欧洲台风|台风战斗机|台风战机', 'eurofighter', 'ef_2000\\w*'],
  ['零式', 'zeke|zero fighter', 'a6m\\S*'],
  ['隼式', 'hayabusa', 'ki_43\\w*'],
  ['钟馗', 'shoki', 'ki_44\\w*'],
  ['飞燕', 'hien', 'ki_61\\w*'],
  ['疾风', 'hayate', 'ki_84\\w*'],
  ['屠龙', 'toryu', 'ki-45\\S*'],
  ['吞龙', 'donryu', 'ki-49\\S*'],
  ['紫电改', 'shiden kai', 'n1k2\\w*'],
  ['阿帕奇', 'apache', '\\w*ah_64\\w*'],
  ['长弓阿帕奇|长弓', 'longbow apache|apache longbow|longbow', 'ah_64[de]\\w*'],
  ['眼镜蛇', 'cobra', 'ah_1\\w*|ah_64a_iaf'],
  ['超级眼镜蛇', 'super cobra', 'ah_1w\\w*'],
  ['科曼奇|科曼契|卡曼契', 'comanche', 'rah_66\\w*'],
  ['夏安|夏延', 'cheyenne', 'ah_56\\w*'],
  ['奇奥瓦|基奥瓦', 'kiowa', 'oh_58\\w*'],
  ['小鸟', 'little bird', 'ah_6m'],
  ['休伊', 'huey', 'uh_1\\w*'],
  ['黑鹰', 'black hawk', 'mh_60\\w*'],
  ['猫鼬', 'mangusta', 'a_129\\w*'],
  ['雌鹿', 'hind', 'mi_(?:24|35)\\w*'],
  ['河马', '', 'mi_8\\w*'],
  ['黑鲨', 'black shark', 'ka_50\\w*'],
  ['短吻鳄', 'alligator', 'ka_52\\w*'],
  ['暗夜猎手|浩劫', '', 'mi_28\\w*'],
  ['', 'havoc', 'mi_28\\w*|intruder_mk_1'],
  ['虎式直升机|虎式武装直升机|虎式武直|虎直升机|虎武直', 'tiger helicopter', 'tiger_\\w+'],
  ['小羚羊|瞪羚', 'gazelle', 'sa_34\\w*'],
  ['云雀', 'alouette', 'sa_31\\w*'],
  ['武直10', '', 'z_10(?:a|me)?'],
  ['武直19', '', 'z_19e?'],
  ['虎式|虎式坦克', '', '\\w+_pzkpfw_vi_ausf_(?:h1|e)_tiger\\w*'],
  ['五号坦克|五号', '', '\\w+_pzkpfw_v_\\w+|germ_panther_ii'],
  ['六号坦克', '', '\\w+_pzkpfw_vi_\\w+|sw_kungstiger'],
  ['五九式|五九', '', 'cn_type_59\\w*'],
  ['六二式|六二', '', '\\w+_type_62'],
  ['六九式|六九', '', 'cn_type_69\\w*'],
  ['九六式坦克|九六坦克', '', 'cn_ztz_96\\w*'],
  ['九九式坦克|九九坦克|九九a', '', 'cn_ztz_99\\w*'],
  ['豹一', '', '\\w+_leopard_1\\w*|germ_leopard_[ik]\\w*'],
  ['豹二', '', '\\w+_leopard_2\\w*'],
];

interface Nickname { key: string; ids: RegExp }
let table: Nickname[] | undefined;
/** Longest first, so that 超级大黄蜂 is not read as 大黄蜂. */
const nicknames = () => (table ??= ROWS.flatMap(([chinese, english, ids]) => {
  const pattern = new RegExp(`^(?:${ids})$`, 'i');
  return `${chinese}|${english}`.split('|').filter(Boolean).map((name) => ({ key: searchKey(name), ids: pattern }));
}).sort((a, b) => b.key.length - a.key.length));

const han = /^\p{Script=Han}/u;
/** What people add to a name without meaning another one. */
const KIND = /^(?:主战)?(?:坦克|战车|战斗机|战机|攻击机|轰炸机|直升机|飞机)$/;

export type NicknameMatch = (id: string, ...names: unknown[]) => boolean;

/**
 * The vehicles a typed nickname stands for, or null if it is none: the whole name (雄猫), its beginning while it is
 * being typed (布拉德), or the name with a model (艾布拉姆斯 M1A2), which one of the vehicle's `names` must then have.
 */
export function nicknameMatcher(query: string): NicknameMatch | null {
  const typed = searchKey(query);
  if (typed.length < 2) return null;
  const whole = nicknames().filter(({ key }) => key === typed);
  if (whole.length) return (id) => whole.some(({ ids }) => ids.test(id));
  for (const { key, ids } of nicknames()) {
    if (!typed.startsWith(key) && !typed.endsWith(key)) continue;
    const rest = typed.startsWith(key) ? typed.slice(key.length) : typed.slice(0, -key.length);
    // "apachee" is no Apache: only a figure or another script may follow a name in Latin letters.
    if (!han.test(key) && /^[a-z]/.test(typed.startsWith(key) ? rest : rest.slice(-1))) continue;
    if (KIND.test(rest)) return (id) => ids.test(id);
    const model = searchMatcher(rest);
    return (id, ...names) => ids.test(id) && model(...names);
  }
  const begun = typed.length >= (han.test(typed) ? 2 : 4) ? nicknames().filter(({ key }) => key.startsWith(typed)) : [];
  return begun.length ? (id) => begun.some(({ ids }) => ids.test(id)) : null;
}

/** A search for vehicles by id, by one of the names or by a nickname. */
export function vehicleMatcher(query: string): NicknameMatch {
  const named = searchMatcher(query), nickname = nicknameMatcher(query);
  // A lone "_" or "-" is in nearly every id and says nothing: then only the names count.
  const byId = !!searchKey(query);
  return (id, ...names) => named(...names, byId ? id : undefined) || (!!nickname && nickname(id, ...names));
}
