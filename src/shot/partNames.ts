// Names of the damage model's parts by their game name (the most exact pattern first).
export const PART_NAMES: [RegExp, string][] = [
  [/^ammo_rack/, '弹药架'],
  [/^track/, '履带'], [/wheel|roller|idler|sprocket/, '车轮'], [/^gun_mask/, '炮盾'],
  [/^composite_armor_turret/, '炮塔复合装甲'], [/^composite_armor_hull/, '车体复合装甲'],
  [/^firewall_armor/, '防火隔板'], [/^nbc_liner/, '三防衬层'], [/^ex_lantern/, '车灯'],
  [/^fire_control_system/, '火控系统'], [/^power_system/, '供电系统'], [/^autoloader/, '自动装弹机'],
  [/^gun_barrel|^barrel/, '炮管'], [/^turret.*front/, '炮塔正面装甲'], [/^turret.*(?:back|rear)/, '炮塔后部装甲'],
  [/^turret.*(?:top|roof)/, '炮塔顶部装甲'], [/^turret.*side/, '炮塔侧面装甲'], [/^turret/, '炮塔装甲'],
  [/^(body|superstructure).*front/, '车体正面装甲'], [/^(body|superstructure).*(?:back|rear)/, '车体后部装甲'],
  [/^(body|superstructure).*(?:top|roof)/, '车体顶部装甲'], [/^(body|superstructure).*bottom/, '车体底部装甲'],
  [/^(body|superstructure).*side/, '车体侧面装甲'], [/^(body|superstructure)/, '车体装甲'],
  [/^ex_armor/, '附加装甲'], [/^ex_decor/, '外部附件'], [/engine/, '发动机'], [/transmission|gearbox/, '变速箱'],
  [/radiator/, '散热器'], [/battery/, '蓄电池'], [/radio_station/, '电台'], [/optic|sight/, '光学设备'],
  [/^drive_turret/, '炮塔传动装置'], [/^(gun|cannon)_breech/, '炮闩'], [/^fuel/, '油箱'],
  [/^driver/, '驾驶员'], [/^gunner/, '炮手'], [/^loader/, '装填手'], [/^commander/, '车长'],
  [/^machine_gunner/, '机枪手'], [/^ammo/, '弹药架'],
];
