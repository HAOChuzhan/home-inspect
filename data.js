// 精装新房开放日验房数据配置（4室2厅2卫 + 双阳台 + 双飘窗 + 设备平台 边户户型）
// 本文件不含任何个人隐私信息，所有数据及照片均仅保存在用户本机浏览器中。

export const ISSUE_TAGS = [
  { id: 'ok', label: '正常无异常', severity: 'ok' },
  { id: 'hollow', label: '空鼓', severity: 'p0' },
  { id: 'leak', label: '渗水/水渍', severity: 'p0' },
  { id: 'crack', label: '裂缝/开裂', severity: 'p0' },
  { id: 'electric', label: '水电/暖通异常', severity: 'p0' },
  { id: 'brand', label: '配置/品牌存疑', severity: 'p0' },
  { id: 'drain', label: '排水慢/反坡', severity: 'p1' },
  { id: 'noise', label: '地板响/五金松', severity: 'p1' },
  { id: 'seal', label: '打胶/封边差', severity: 'p1' },
  { id: 'scratch', label: '划痕/磕碰/色差', severity: 'p2' }
];

export const OPENING_TASKS = [
  {
    id: 'open_power',
    title: '① 合上强电箱总闸，打开全屋灯光并测试开关',
    hint: '确认全屋照明与插座正常供电，顺手听有无异常蜂鸣'
  },
  {
    id: 'open_ac',
    title: '② 开启中央空调至最低温制冷（连续运行 ≥30 分钟）',
    hint: '点击下方启动计时，离场前摸风口与检修口查冷凝水滴漏'
  },
  {
    id: 'open_water',
    title: '③ 厨房水槽 + 公卫/主卫台盆各蓄半盆水',
    hint: '蓄水静置 20 分钟以上，离场前同时拔塞测主管道排水与渗漏'
  }
];

export const CLOSING_TASKS = [
  {
    id: 'close_ac',
    title: '① 复查空调出风口、回风口及吊顶检修口有无冷凝水滴漏',
    hint: '运行满 30 分钟后最易暴露冷凝水管反坡或接口漏水'
  },
  {
    id: 'close_drain',
    title: '② 厨卫台盆同时拔塞放水 + 淋浴/地漏倒水测试',
    hint: '边放水边蹲下摸水槽与浴室柜下方存水弯，确认滴水不漏、不返水'
  },
  {
    id: 'close_sign',
    title: '③ 拍下现场整改单留底，关闭全屋水阀、总电闸与外窗',
    hint: '导出 ZIP 验房包后，离场前核对随身工具别遗漏'
  }
];

// 分组实测尺寸：覆盖全屋定制柜体初报价 + 家电/窗帘/飘窗 + 净高与暖通
export const MEASUREMENT_GROUPS = [
  {
    id: 'cabinet',
    title: '一、全屋定制柜体报价尺寸（核心按 宽 × 高 算投影面积）',
    tip: '每处顺手看顶部有无梁/石膏线、墙面有无开关/电箱/立管，避免后期加收异形切角费。',
    items: [
      { id: 'm_cab_entry', label: '玄关鞋柜位（宽 × 高 × 垛深）', placeholder: '例：1400 × 2650 × 380 mm', hint: '顺记强弱电箱离地高度' },
      { id: 'm_cab_dining', label: '餐厅餐边柜（公卫外墙：宽 × 高 × 深）', placeholder: '例：2200 × 2650 × 380 mm', hint: '顺记墙面插座高度' },
      { id: 'm_cab_tv', label: '客厅电视墙/电视柜（下方实墙宽 × 高）', placeholder: '例：3600 × 2650 mm', hint: '决定悬空柜或满墙柜' },
      { id: 'm_cab_balc', label: '右侧长阳台家政柜（宽 × 高 × 深 + 管尺寸）', placeholder: '例：1200 × 2650 × 650（包管200×350）', hint: '避让双立管与地漏' },
      { id: 'm_cab_master', label: '主卧满墙大衣柜（右墙：宽 × 高 × 垛深）', placeholder: '例：3600 × 2750 × 620 mm', hint: '全屋最大投影，看梁高' },
      { id: 'm_cab_mid', label: '下中次卧衣柜（顶墙/侧墙：宽 × 高 × 垛深）', placeholder: '例：1800 × 2750 × 600 mm', hint: '避开门扇开启与开关' },
      { id: 'm_cab_rb', label: '右下次卧衣柜 + 右窗书桌（宽 × 高 × 深）', placeholder: '例：衣柜2400×2750 / 书桌1200×550', hint: '左墙衣柜、右窗书桌' },
      { id: 'm_cab_nb', label: '上方次卧衣柜 + 北窗书桌（宽 × 高 × 深）', placeholder: '例：衣柜2200×2750 / 书桌1500×550', hint: '核对北窗台离地高' }
    ]
  },
  {
    id: 'appliance_window',
    title: '二、家电预留、搬运通道与窗帘/飘窗报价尺寸',
    tip: '决定零嵌冰箱/洗烘能否严丝合缝、一门到顶柜门能否进电梯，以及窗帘/封窗报价。',
    items: [
      { id: 'm_fridge', label: '厨房冰箱预留位（宽 × 深 × 高）', placeholder: '例：920 × 650 × 2100 mm', hint: '确认燃气表/插座不侵占' },
      { id: 'm_washer', label: '右侧长阳台洗烘位（宽 × 深 × 高）', placeholder: '例：660 × 650 × 1800 mm', hint: '叠放需高度 ≥1800mm' },
      { id: 'm_entry_door', label: '入户门洞 + 电梯门净宽 × 净高', placeholder: '例：入户900×2150 / 电梯900×2100', hint: '核对大件与通顶门板进门' },
      { id: 'm_curtain', label: '客厅/主卧窗帘盒（总长 × 盒内宽 × 落地高）', placeholder: '例：客厅4200×200×2650 mm', hint: '双轨+电动建议盒宽 ≥200' },
      { id: 'm_baywin', label: '主卧/次卧飘窗（宽 × 进深 × 离地高）', placeholder: '例：主卧2200×600×480 / 次卧1800×600', hint: '算飘窗垫/帘及真假飘窗' },
      { id: 'm_sbalc', label: '右下小阳台开口（宽 × 栏杆上净高 × 进深）', placeholder: '例：2600 × 1650 × 1350 mm', hint: '后期封窗/做储物矮柜用' }
    ]
  },
  {
    id: 'height_hvac',
    title: '三、基础净高复核与暖通数据',
    tip: '合同标注主要房间净高不小于 2.300m，顺手记录地暖压力表核验保压。',
    items: [
      { id: 'm_living_h', label: '客厅净高（吊顶下 / 顶板下）', placeholder: '例：2.58m / 2.85m', hint: '合同参考 ≥2.30m' },
      { id: 'm_master_h', label: '主卧净高（未吊顶区）', placeholder: '例：2.82m', hint: '决定一门到顶是否超 2.75m' },
      { id: 'm_kitchen_h', label: '厨房 & 卫生间净高（吊顶下）', placeholder: '例：厨2.40m / 卫2.38m', hint: '合同参考 ≥2.30m' },
      { id: 'm_floorheat', label: '地暖分集水器压力表读数（如有）', placeholder: '例：0.4 MPa（保压正常）', hint: '低于 0.2 MPa 需报修' }
    ]
  },
  {
    id: 'remodel_check',
    title: '四、改造定稿必核尺寸（双隐形门 + 12㎡衣帽间 + 主卫移门）',
    tip: '现场实测这 6 项即可最终拍板隔墙是否需左移 25cm、主卫门右移及双隐形门对称方案。',
    items: [
      { id: 'm_rem_span', label: '客厅两黑剪力墙间总净跨（主卫黑墙→阳台黑墙）', placeholder: '例：4350 mm（预估约 4.35m）', hint: '核对 0.9+2.55+0.9 对称双隐形门' },
      { id: 'm_rem_rbdoor', label: '客厅下墙右段（原门垛→阳台黑墙左缘净宽）', placeholder: '例：1420 mm（预估约 1.4m）', hint: '核对右下次卧新开 0.9m 隐形门余量' },
      { id: 'm_rem_closetw', label: '原中下次卧（衣帽间）墙到墙真实净宽', placeholder: '例：2520 mm（≥2650可免移墙）', hint: '决定隔墙是否需向主卧左移 25cm' },
      { id: 'm_rem_masterwh', label: '原主卧真实净宽 × 不含飘窗净进深', placeholder: '例：3390 × 4610 mm', hint: '确认左移 25cm 后床尾仍 ≥90cm' },
      { id: 'm_rem_mbath', label: '主卫现状：淋浴/马桶/台盆各自靠墙与尺寸', placeholder: '例：左淋浴 / 北台盆 / 右马桶', hint: '核对主卫门右移至黑墙旁是否撞台盆' },
      { id: 'm_rem_beamcat', label: '主卧/衣帽间隔墙上方梁底高 + 南窗防猫纱窗', placeholder: '例：梁底 2450mm / 已配金刚网纱窗', hint: '决定 1.5m 双开门顶高与养猫安全' }
    ]
  }
];

export const DEFAULT_MEASUREMENTS = MEASUREMENT_GROUPS.flatMap((g) => g.items);

export const STAGES = [
  {
    id: 's0',
    code: '00',
    shortName: '0 开局/公区',
    folderName: '00_开局公区与清单',
    title: '阶段 0：进门开局动作 + 公区与清单留底',
    duration: '约 5 分钟',
    summary: '进门先完成“开灯、开空调制冷、台盆蓄水”三件事，顺手拍好公区与合同精装交付清单。',
    slots: [
      {
        id: 's0-1',
        code: '0-1',
        title: '电梯厅与入户门外侧全景',
        priority: 'must',
        tip: '退后两步拍全门外公区、入户门外漆面、门框与外墙收口，顺便量一下电梯门宽和高（记入右上角“尺寸”）。'
      },
      {
        id: 's0-2',
        code: '0-2',
        title: '合同精装修交付标准清单（如有）',
        priority: 'optional',
        tip: '拍清晰品牌与型号清单，回流后可帮你逐项比对厨卫电器、洁具、暖通与门窗是否存在降标。'
      }
    ]
  },
  {
    id: 's1',
    code: '01',
    shortName: '1 入户/上卧',
    folderName: '01_入户玄关与上方次卧',
    title: '阶段 1：入户玄关 + 上方左侧次卧',
    duration: '约 8 分钟',
    summary: '检查左侧外开入户门密封、玄关柜/强弱电箱回路，以及入户左侧（图上方）次卧的外窗、门顶封边与地板。',
    slots: [
      {
        id: 's1-1',
        code: '1-1',
        title: '入户门内侧、门框及底部缝隙',
        priority: 'must',
        tip: '检查合页顺滑、防撞条完整、反锁顺畅；门底缝隙夹一张纸或放硬币拍特写看严密性。'
      },
      {
        id: 's1-2',
        code: '1-2',
        title: '智能门锁品牌型号与玄关鞋柜位',
        priority: 'must',
        tip: '拍清门锁正面 Logo 及内侧铭牌；如有精装玄关柜查铰链与背板，无柜则顺手点右上角“尺寸”记下鞋柜位宽×高×深。'
      },
      {
        id: 's1-3',
        code: '1-3',
        title: '强电箱回路标签 + 弱电箱内部',
        priority: 'must',
        tip: '打开箱门分别拍清每一路空开标签是否齐全，弱电箱拍光纤/网线口、预留电源及距地高度（玄关柜背板开孔用）。'
      },
      {
        id: 's1-4',
        code: '1-4',
        title: '上方次卧：门口全景 + 门顶封边',
        priority: 'must',
        tip: '站在门口拍全景定位；顺手举高手机盲拍一张木门顶面，核实是否刷漆封边（精装常见漏项）。'
      },
      {
        id: 's1-5',
        code: '1-5',
        title: '上方次卧：外窗密封、保护膜与窗台下口',
        priority: 'must',
        tip: '重点拍窗框四角、窗台下口有无渗水发黄；斜看玻璃查划痕，核实外侧保护膜是否已撕除。'
      },
      {
        id: 's1-6',
        code: '1-6',
        title: '上方次卧：侧光墙面、木地板与网口插座',
        priority: 'must',
        tip: '关闪光灯用手电贴墙斜照拍漆面；踩地板听异响（有响处红圈标注）；测插座相位并拍网线口位置。'
      }
    ]
  },
  {
    id: 's2',
    code: '02',
    shortName: '2 厨房/设备',
    folderName: '02_厨房与设备平台',
    title: '阶段 2：厨房 + 右上角设备平台',
    duration: '约 12 分钟',
    summary: '精装重灾区：核对厨电铭牌、燃气表位置、地暖分集水器压力表、水槽下方查渗漏、橱柜五金与设备平台立管。',
    slots: [
      {
        id: 's2-1',
        code: '2-1',
        title: '厨房门口全景（台面与上下柜对齐）',
        priority: 'must',
        tip: '正面拍全吊柜、地柜与台面，重点看柜门横平竖直、拼接缝大小及冰箱位预留空间。'
      },
      {
        id: 's2-2',
        code: '2-2',
        title: '厨电与水龙头品牌铭牌合集',
        priority: 'must',
        tip: '烟机、灶具、热水器/壁挂炉、洗碗机（如有）、水槽龙头各拍正面 + 铭牌特写（可多拍几张）。'
      },
      {
        id: 's2-3',
        code: '2-3',
        title: '水槽下方管道、抽屉五金与背板',
        priority: 'must',
        tip: '开柜门打手电拍存水弯、角阀、台下盆托架；拉出全部抽屉/拉篮试阻尼，看背板有无受潮霉点或挡插座。'
      },
      {
        id: 's2-4',
        code: '2-4',
        title: '燃气表、燃气阀门与报警器位置',
        priority: 'must',
        tip: '必拍燃气表与立管走向！核实是否阻挡冰箱位或橱柜门开关（后期改燃气管审批难且费用高）。'
      },
      {
        id: 's2-5',
        code: '2-5',
        title: '地暖分集水器压力表 + 吊顶烟道检修口',
        priority: 'must',
        tip: '找到地暖分集水器（多在厨房地柜/阳台柜内），拍清压力表读数与阀门标识；能开吊顶检修口则拍烟道接口。'
      },
      {
        id: 's2-6',
        code: '2-6',
        title: '墙地砖空鼓、台面打胶与冰箱位尺寸',
        priority: 'must',
        tip: '空鼓锤逐块轻敲，空鼓处贴标或拍后红圈标注；拍台面前后挡水条打胶；拉卷尺拍冰箱位宽深并录入“尺寸”。'
      },
      {
        id: 's2-7',
        code: '2-7',
        title: '右上角设备平台：全景、立管烟道与窗外实景',
        priority: 'must',
        tip: '拍靠厨房侧方形烟道/立管根部防水、空调外机位与百叶牢固度、地漏坡度，向外拍 1 张看外机是否与邻居打架。'
      }
    ]
  },
  {
    id: 's3',
    code: '03',
    shortName: '3 客餐/阳台',
    folderName: '03_餐客厅与右侧长阳台',
    title: '阶段 3：餐客厅 + 右侧长阳台',
    duration: '约 12 分钟',
    summary: '核验大面积地砖、吊顶开裂、空调/新风运行、墙面侧光、长阳台密封与双立管排水，以及餐边柜/电视墙/阳台柜尺寸。',
    slots: [
      {
        id: 's3-1',
        code: '3-1',
        title: '餐厅与客厅双向全景',
        priority: 'must',
        tip: '餐厅往客厅、客厅往餐厅各拍 1 张广角全景，带入顶面吊顶、公卫外侧餐边柜墙面与通铺地砖。'
      },
      {
        id: 's3-2',
        code: '3-2',
        title: '吊顶拐角、中央空调风口与窗帘盒',
        priority: 'must',
        tip: '拍 L/T 型吊顶转角有无裂纹、空调出回风口安装缝隙、窗帘盒宽度及电动窗帘预留插座。'
      },
      {
        id: 's3-3',
        code: '3-3',
        title: '新风主机检修口与温控/新风面板（如有）',
        priority: 'optional',
        tip: '测试温控与新风面板调档灵敏度，听出风口噪音大小，拍面板品牌型号及新风检修口位置。'
      },
      {
        id: 's3-4',
        code: '3-4',
        title: '墙面侧光平整度、电视墙插座相位与网口',
        priority: 'must',
        tip: '手电贴墙斜照下方电视墙及餐边墙拍漆面；插座插相位仪拍亮灯，同时拍清电视墙预留网线面板。'
      },
      {
        id: 's3-5',
        code: '3-5',
        title: '右侧长阳台：全景、顶面防渗与门窗保护膜',
        priority: 'must',
        tip: '从上端向下端拍长阳台全景；抬头拍顶面查水渍；拍推拉门轨道、玻璃 3C 标、划痕与外侧保护膜状态。'
      },
      {
        id: 's3-6',
        code: '3-6',
        title: '长阳台下端双立管、地漏排水与洗烘家政柜位',
        priority: 'must',
        tip: '拍双立管根部防水与包管尺寸；掀开地漏盖板拍管内杂物；倒半瓶水斜拍流向；量洗烘家政位宽深高记入“尺寸”。'
      },
      {
        id: 's3-7',
        code: '3-7',
        title: '右侧长阳台窗外视野与周边环境实景',
        priority: 'optional',
        tip: '向外拍 1–2 张看楼间距、采光遮挡，留意下方是否有垃圾站、配电房、地库坡道或高架噪音源。'
      }
    ]
  },
  {
    id: 's4',
    code: '04',
    shortName: '4 公卫/主卫',
    folderName: '04_公卫与主卫',
    title: '阶段 4：双明卫专项（中部公卫 + 下方主卫）',
    duration: '约 12 分钟',
    summary: '渗漏与返臭重灾区：查过门石、木门底端防水、包管空鼓、台盆下水、吊顶内防漏，以及双卫背面墙脚渗水。',
    slots: [
      {
        id: 's4-1',
        code: '4-1',
        title: '公卫：门口全景、过门石与木门底端防潮',
        priority: 'must',
        tip: '确认湿区低于外部走廊，拍清过门石打胶、门套底端防水封边以及木门顶/底封边。'
      },
      {
        id: 's4-2',
        code: '4-2',
        title: '公卫：洁具品牌、台盆下方与左热右冷',
        priority: 'must',
        tip: '拍马桶/花洒/浴室柜/浴霸品牌；打手电拍台盆下存水弯与角阀；测左热右冷及马桶冲水力度。'
      },
      {
        id: 's4-3',
        code: '4-3',
        title: '公卫：管道井包管空鼓、地漏与左侧外窗',
        priority: 'must',
        tip: '敲击淋浴区与下角管道井瓷砖（空鼓红圈标）；掀地漏盖板拍管内并倒水测坡度；拍外窗下口打胶与保护膜。'
      },
      {
        id: 's4-4',
        code: '4-4',
        title: '主卫：门口全景、洁具品牌与台盆下方',
        priority: 'must',
        tip: '拍主卫门口过门石、马桶底座打胶、智能马桶防水插座、浴室柜下方存水弯及洁具铭牌。'
      },
      {
        id: 's4-5',
        code: '4-5',
        title: '主卫：淋浴区空鼓、地漏排水与左侧外窗',
        priority: 'must',
        tip: '空鼓锤敲淋浴墙地砖；拍挡水条密封打胶、地漏内壁与倒水反光、外窗密封与玻璃划痕。'
      },
      {
        id: 's4-6',
        code: '4-6',
        title: '双卫吊顶检修口内部（查楼上管根渗漏）',
        priority: 'optional',
        tip: '如铝扣板或检修口方便打开，伸手机开闪光灯往上拍楼上排水管及管根，看有无水渍或滴水。'
      },
      {
        id: 's4-7',
        code: '4-7',
        title: '双卫“背面墙脚”防渗排查（玄关/餐厅 & 主卧侧）',
        priority: 'must',
        tip: '蹲下拍公卫背面（玄关/餐边墙脚）和主卫背面（主卧靠卫墙脚）踢脚线与乳胶漆，查有无潮湿起皮发黄。'
      }
    ]
  },
  {
    id: 's5',
    code: '05',
    shortName: '5 三卧/飘窗',
    folderName: '05_三间卧室飘窗与小阳台',
    title: '阶段 5：下方三间卧室 + 双飘窗 + 右下角小阳台',
    duration: '约 14 分钟',
    summary: '按“左下主卧 → 下中次卧 → 右下转角次卧与小阳台”顺时针验，严查边户飘窗渗水、转角裂缝，顺手量各卧衣柜墙尺寸。',
    slots: [
      {
        id: 's5-1',
        code: '5-1',
        title: '主卧（左下）：全景、木地板异响与双控开关',
        priority: 'must',
        tip: '门口及对角各拍全景；踩木地板听异响；试双控开关与网口；顺手量右侧衣柜墙宽×高×垛深记入“尺寸”。'
      },
      {
        id: 's5-2',
        code: '5-2',
        title: '主卧飘窗：顶角防渗、石材台面、结构与窗外实景',
        priority: 'must',
        tip: '抬头拍飘窗顶板与左右墙角查水渍；拍石材打胶、玻璃 3C 与保护膜；向外拍 1 张实景，核对真假飘窗并量进深。'
      },
      {
        id: 's5-3',
        code: '5-3',
        title: '中间次卧（下中）：全景、侧光墙面与门顶封边',
        priority: 'must',
        tip: '拍门口全景 + 侧光主墙平整度 + 举高拍门顶封边；踩地板查异响，测床头插座相位与网口，量衣柜位宽×高×深。'
      },
      {
        id: 's5-4',
        code: '5-4',
        title: '中间次卧飘窗：顶角防渗、台面与窗框密封',
        priority: 'must',
        tip: '拍飘窗顶部及两侧转角防渗、石材接缝打胶、窗扇执手与排水孔，核实外侧保护膜是否撕净。'
      },
      {
        id: 's5-5',
        code: '5-5',
        title: '右下角次卧：全景、右侧外窗与转角外墙裂缝',
        priority: 'must',
        tip: '双面外墙重点拍右侧外窗密封及剪力墙转角有无竖向/斜向裂缝，兼查地板、门顶封边、网口并量左墙衣柜位尺寸。'
      },
      {
        id: 's5-6',
        code: '5-6',
        title: '右下角小阳台：推拉门、立管地漏、护栏与窗外实景',
        priority: 'must',
        tip: '拍小阳台全景、右上角立管/地漏根部（掀盖拍+倒水看流向）、栏杆固定点、顶面防渗及窗外视野实景。'
      }
    ]
  },
  {
    id: 's6',
    code: '06',
    shortName: '6 复查/收尾',
    folderName: '06_离场复查净高与收尾',
    title: '阶段 6：离场时间差复查 + 定制报价尺寸与整改单',
    duration: '约 6 分钟',
    summary: '先完成“摸空调冷凝水、厨卫同时拔塞放水、拍整改单”三项离场复查，再补齐定制报价尺寸表并打包导出。',
    slots: [
      {
        id: 's6-1',
        code: '6-1',
        title: '离场复查：空调运行 ≥30 分钟后风口 + 同时放水结果',
        priority: 'must',
        tip: '摸完风口/检修口无凝水，且厨房水槽+双卫台盆同时拔塞放水后，若发现滴水/返水立刻拍照并红圈标注。'
      },
      {
        id: 's6-2',
        code: '6-2',
        title: '关键净高与定制柜位实测读数留证',
        priority: 'optional',
        tip: '挑客厅、主卧或重要柜体墙面拍下卷尺/测距仪读数，并在下方“定制报价实测尺寸”补全数值。'
      },
      {
        id: 's6-3',
        code: '6-3',
        title: '开放日现场整改单/问题记录表留底',
        priority: 'must',
        tip: '离开前把现场签字的整改单拍一张高清照留底，方便正式交付时逐条复验销项。'
      }
    ]
  }
];

// 精细交互式户型图无缝房间多边形（严格 1:1 复刻原图 7500/9200 × 15150 比例，零白隙，全门洞对齐）
// 坐标系：viewBox 0 0 460 640，36px = 1m（X: 58..390=332px=9.2m, 上宽120..390=270px=7.5m, Y: 46..592=546px=15.15m）
export const FLOORPLAN_ZONES = [
  {
    id: 'z_nbed',
    stageId: 's1',
    label: '上方次卧',
    path: 'M 120 46 H 222 V 176 H 120 Z',
    labelX: 162,
    labelY: 79,
    showCount: true
  },
  {
    id: 'z_entry',
    stageId: 's1',
    label: '玄关',
    path: 'M 120 176 H 222 V 224 H 120 Z',
    labelX: 158,
    labelY: 208,
    showCount: false
  },
  {
    id: 'z_kitchen',
    stageId: 's2',
    label: '厨房',
    path: 'M 222 84 H 330 V 188 H 222 Z',
    labelX: 280,
    labelY: 148,
    showCount: true
  },
  {
    id: 'z_equip',
    stageId: 's2',
    label: '设备\n平台',
    path: 'M 330 84 H 390 V 216 H 330 Z',
    labelX: 360,
    labelY: 170,
    showCount: true
  },
  {
    id: 'z_living',
    stageId: 's3',
    label: '餐客厅',
    // 无缝涵盖：餐厅 + 客厅 + 左侧入户过渡走廊 + 下方卧室过道（彻底消除白格）
    path: 'M 222 188 H 330 V 396 H 278 V 436 H 186 V 392 H 160 V 324 H 172 V 224 H 222 Z',
    labelX: 256,
    labelY: 274,
    showCount: true
  },
  {
    id: 'z_rbalc',
    stageId: 's3',
    label: '右侧\n长阳台',
    path: 'M 330 216 H 390 V 396 H 330 Z',
    labelX: 360,
    labelY: 268,
    showCount: true
  },
  {
    id: 'z_pbath',
    stageId: 's4',
    label: '公卫',
    path: 'M 120 224 H 172 V 324 H 120 Z',
    labelX: 155,
    labelY: 264,
    showCount: true
  },
  {
    id: 'z_mbath',
    stageId: 's4',
    label: '主卫',
    path: 'M 58 324 H 160 V 392 H 58 Z',
    labelX: 109,
    labelY: 368,
    showCount: true
  },
  {
    id: 'z_mbed',
    stageId: 's5',
    label: '主卧',
    path: 'M 58 392 H 186 V 592 H 58 Z',
    labelX: 118,
    labelY: 420,
    showCount: true
  },
  {
    id: 'z_cbed',
    stageId: 's5',
    label: '下中次卧',
    path: 'M 186 436 H 278 V 592 H 186 Z',
    labelX: 244,
    labelY: 462,
    showCount: true
  },
  {
    id: 'z_rbed',
    stageId: 's5',
    label: '右下次卧',
    path: 'M 278 396 H 390 V 592 H 278 Z',
    labelX: 334,
    labelY: 486,
    showCount: true
  }
];

// 改造定稿版全屋多边形（方案1对称双隐形门 + 吃掉过道12㎡衣帽间隔墙左移25cm + 主卫门右移 + 极简猫咪飘窗）
export const REMODEL_FLOORPLAN_ZONES = [
  {
    id: 'rz_nbed',
    stageId: 's1',
    label: '上方次卧',
    path: 'M 120 46 H 222 V 176 H 120 Z',
    labelX: 162,
    labelY: 79,
    showCount: true
  },
  {
    id: 'rz_entry',
    stageId: 's1',
    label: '玄关',
    path: 'M 120 176 H 222 V 224 H 120 Z',
    labelX: 158,
    labelY: 208,
    showCount: false
  },
  {
    id: 'rz_kitchen',
    stageId: 's2',
    label: '厨房',
    path: 'M 222 84 H 330 V 188 H 222 Z',
    labelX: 280,
    labelY: 148,
    showCount: true
  },
  {
    id: 'rz_equip',
    stageId: 's2',
    label: '设备\n平台',
    path: 'M 330 84 H 390 V 216 H 330 Z',
    labelX: 360,
    labelY: 170,
    showCount: true
  },
  {
    id: 'rz_living',
    stageId: 's3',
    label: '餐客厅',
    // 客厅下方拉通齐平至 y=396（原过道已 100% 吃进衣帽间！）
    path: 'M 222 188 H 330 V 396 H 160 V 324 H 172 V 224 H 222 Z',
    labelX: 256,
    labelY: 274,
    showCount: true
  },
  {
    id: 'rz_rbalc',
    stageId: 's3',
    label: '右侧\n长阳台',
    path: 'M 330 216 H 390 V 396 H 330 Z',
    labelX: 360,
    labelY: 268,
    showCount: true
  },
  {
    id: 'rz_pbath',
    stageId: 's4',
    label: '公卫',
    path: 'M 120 224 H 172 V 324 H 120 Z',
    labelX: 155,
    labelY: 264,
    showCount: true
  },
  {
    id: 'rz_mbath',
    stageId: 's4',
    label: '主卫(移门)',
    path: 'M 58 324 H 160 V 392 H 58 Z',
    labelX: 108,
    labelY: 366,
    showCount: true
  },
  {
    id: 'rz_mbed',
    stageId: 's5',
    label: '开阔大主卧',
    // 隔墙向主卧微移 25cm (x=177)，净宽约 3.14m，方正零隔断
    path: 'M 58 392 H 177 V 592 H 58 Z',
    labelX: 114,
    labelY: 432,
    showCount: true
  },
  {
    id: 'rz_closet',
    stageId: 's5',
    label: '12㎡衣帽间',
    // 吃进原过道(y=396..436) + 隔墙左移至 x=177，净宽约 2.75m
    path: 'M 177 396 H 278 V 592 H 177 Z',
    labelX: 224,
    labelY: 433,
    showCount: true
  },
  {
    id: 'rz_rbed',
    stageId: 's5',
    label: '右下次卧',
    path: 'M 278 396 H 390 V 592 H 278 Z',
    labelX: 334,
    labelY: 436,
    showCount: true
  }
];
