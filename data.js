// 精装新房开放日验房数据配置（完全匹配 4室2厅2卫 + 双阳台 + 双飘窗 + 设备平台 边户户型）
// 本文件不含任何个人隐私信息，所有数据及照片均仅保存在用户本机浏览器中。

export const ISSUE_TAGS = [
  { id: 'ok', label: '正常无异常', severity: 'ok' },
  { id: 'hollow', label: '空鼓', severity: 'p0' },
  { id: 'leak', label: '渗水/水渍', severity: 'p0' },
  { id: 'crack', label: '裂缝/开裂', severity: 'p0' },
  { id: 'electric', label: '水电异常', severity: 'p0' },
  { id: 'brand', label: '配置/品牌存疑', severity: 'p0' },
  { id: 'drain', label: '排水慢/反坡', severity: 'p1' },
  { id: 'noise', label: '地板响/五金松', severity: 'p1' },
  { id: 'seal', label: '打胶/收口差', severity: 'p1' },
  { id: 'scratch', label: '划痕/磕碰/色差', severity: 'p2' }
];

export const DEFAULT_MEASUREMENTS = [
  { id: 'm_living_h', label: '客厅净高（吊顶下 / 顶板下）', placeholder: '例：2.58m / 2.85m', hint: '合同参考 ≥2.30m' },
  { id: 'm_master_h', label: '主卧净高', placeholder: '例：2.82m', hint: '合同参考 ≥2.30m' },
  { id: 'm_kitchen_h', label: '厨房净高（吊顶下）', placeholder: '例：2.40m', hint: '合同参考 ≥2.30m' },
  { id: 'm_bath_h', label: '卫生间净高（吊顶下）', placeholder: '例：2.38m', hint: '合同参考 ≥2.30m' },
  { id: 'm_fridge', label: '厨房冰箱位（宽 × 深 × 高）', placeholder: '例：920 × 650 × 2100 mm', hint: '核对后期冰箱尺寸' },
  { id: 'm_washer', label: '右侧长阳台洗衣机位（宽 × 深）', placeholder: '例：660 × 650 mm', hint: '双立管旁预留位' },
  { id: 'm_curtain', label: '客厅/主卧窗帘盒宽度', placeholder: '例：200 mm（双轨+电动）', hint: '确认是否预留插座' }
];

export const STAGES = [
  {
    id: 's0',
    code: '00',
    shortName: '0 公区/清单',
    folderName: '00_公区与清单',
    title: '阶段 0：公区与精装清单留底',
    duration: '约 5 分钟',
    summary: '进门先拍电梯厅与门外公区，合总闸通电试灯、开空调，顺手把精装交付清单拍下来方便对照。',
    slots: [
      {
        id: 's0-1',
        code: '0-1',
        title: '电梯厅与入户门外侧全景',
        priority: 'must',
        tip: '退后两步拍全门外公区、入户门外漆面、门框与外墙收口，顺便看一眼电井/水井门外观。'
      },
      {
        id: 's0-2',
        code: '0-2',
        title: '合同精装修交付标准清单（如有）',
        priority: 'optional',
        tip: '拍清晰品牌与型号清单，回流后可帮你逐项比对厨卫电器、洁具、门窗是否存在降标。'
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
    summary: '检查左侧外开入户门密封与锁具、玄关强弱电箱回路标识，以及入户左侧（图上方）次卧的外窗与地板。',
    slots: [
      {
        id: 's1-1',
        code: '1-1',
        title: '入户门内侧、门框及底部缝隙',
        priority: 'must',
        tip: '检查合页顺滑、防撞条完整、反锁顺畅；门底缝隙可夹一张纸或放硬币拍特写看严密性。'
      },
      {
        id: 's1-2',
        code: '1-2',
        title: '智能门锁品牌型号与面板',
        priority: 'must',
        tip: '拍清门锁正面 Logo 及内侧铭牌，试用把手与反锁钮有无松旷卡顿。'
      },
      {
        id: 's1-3',
        code: '1-3',
        title: '强电箱回路标签 + 弱电箱内部',
        priority: 'must',
        tip: '打开箱门分别拍清每一路空开标签是否齐全，弱电箱看光纤/网线口及电源插座。'
      },
      {
        id: 's1-4',
        code: '1-4',
        title: '上方次卧：门口全景',
        priority: 'must',
        tip: '站在房门口拍全景（带入门框），作为该房间定位基准照。'
      },
      {
        id: 's1-5',
        code: '1-5',
        title: '上方次卧：外窗密封与窗台下口',
        priority: 'must',
        tip: '重点拍窗框四角、窗台下口有无渗水发黄或发霉，拍玻璃 3C 标识及五金执手。'
      },
      {
        id: 's1-6',
        code: '1-6',
        title: '上方次卧：侧光墙面与木地板收口',
        priority: 'must',
        tip: '关闪光灯用手电贴墙斜照拍漆面平整度；走一圈踩地板拼缝，有响声处贴便签写“响”再拍。'
      }
    ]
  },
  {
    id: 's2',
    code: '02',
    shortName: '2 厨房/设备',
    folderName: '02_厨房与设备平台',
    title: '阶段 2：厨房 + 右上角设备平台',
    duration: '约 10 分钟',
    summary: '精装重灾区：重点核对电器品牌铭牌、水槽下方放水查渗漏、敲墙地砖空鼓、检查设备平台烟道立管封堵。',
    slots: [
      {
        id: 's2-1',
        code: '2-1',
        title: '厨房门口全景（台面与上下柜）',
        priority: 'must',
        tip: '正面拍全吊柜、地柜与台面，重点看柜门是否横平竖直、拼接缝大小是否均匀。'
      },
      {
        id: 's2-2',
        code: '2-2',
        title: '厨电与水龙头品牌铭牌合集',
        priority: 'must',
        tip: '烟机、灶具、热水器/壁挂炉、洗碗机（如有）、水槽龙头各拍正面 + 铭牌特写（可本槽多拍几张）。'
      },
      {
        id: 's2-3',
        code: '2-3',
        title: '水槽下方管道与满水排水测试',
        priority: 'must',
        tip: '开柜门打手电拍存水弯、角阀、台下盆加固托架；水槽放半盆水后拔塞排水，再拍一次确认无滴水。'
      },
      {
        id: 's2-4',
        code: '2-4',
        title: '墙地砖空鼓与台面打胶收口',
        priority: 'must',
        tip: '空鼓锤逐块轻敲，空鼓砖贴便签写“空”再拍全景；顺手拍台面前后挡水条打胶与拼接缝。'
      },
      {
        id: 's2-5',
        code: '2-5',
        title: '吊顶检修口/烟道接口与冰箱位尺寸',
        priority: 'optional',
        tip: '若能打开吊顶检修口，开闪光灯往烟道处拍 1 张；用卷尺拉出冰箱位净宽净深拍读数。'
      },
      {
        id: 's2-6',
        code: '2-6',
        title: '右上角设备平台：全景、立管烟道与地漏',
        priority: 'must',
        tip: '重点拍靠厨房墙侧方形立管/烟道根部防水封堵、空调外机位、百叶/栏杆牢固度及地漏坡度。'
      }
    ]
  },
  {
    id: 's3',
    code: '03',
    shortName: '3 客餐/阳台',
    folderName: '03_餐客厅与右侧长阳台',
    title: '阶段 3：餐客厅 + 右侧长阳台',
    duration: '约 10 分钟',
    summary: '核验大面积通铺地面、吊顶拐角开裂、空调风口、插座相位，重点查右侧长阳台密封及下端双立管排水。',
    slots: [
      {
        id: 's3-1',
        code: '3-1',
        title: '餐厅与客厅双向全景',
        priority: 'must',
        tip: '餐厅往客厅、客厅往餐厅各拍 1 张广角全景，带入顶面吊顶与通铺地砖。'
      },
      {
        id: 's3-2',
        code: '3-2',
        title: '吊顶拐角、空调风口与窗帘盒',
        priority: 'must',
        tip: '拍 L/T 型吊顶转角有无裂纹、空调出/回风口缝隙、窗帘盒宽度及预留插座（开机听有无异响）。'
      },
      {
        id: 's3-3',
        code: '3-3',
        title: '墙面侧光平整度与插座相位检测',
        priority: 'must',
        tip: '手电贴墙斜照电视墙与沙发墙拍漆面；插相位仪拍亮灯状态，顺手看并排插座是否水平。'
      },
      {
        id: 's3-4',
        code: '3-4',
        title: '右侧长阳台：全景、顶面与门窗密封',
        priority: 'must',
        tip: '从上端向下端拍长阳台全景；抬头拍顶面查渗水黄斑；拍推拉门轨道、窗框下口打胶与玻璃 3C 标。'
      },
      {
        id: 's3-5',
        code: '3-5',
        title: '长阳台下端双立管、地漏与洗衣机位',
        priority: 'must',
        tip: '拍两根立管根部防水收口；掀开地漏盖板拍管内杂物；倒半瓶水斜拍流向；拉卷尺拍洗衣机位宽深。'
      }
    ]
  },
  {
    id: 's4',
    code: '04',
    shortName: '4 公卫/主卫',
    folderName: '04_公卫与主卫',
    title: '阶段 4：双明卫专项（中部公卫 + 下方主卫）',
    duration: '约 10 分钟',
    summary: '渗漏与返臭重灾区：逐一排查过门石打胶、淋浴挡水条、管井包管空鼓、台盆下水、外窗防水及吊顶内楼上排水管。',
    slots: [
      {
        id: 's4-1',
        code: '4-1',
        title: '公卫：门口全景、过门石与门套底部',
        priority: 'must',
        tip: '确认湿区低于外部走廊，拍清过门石两侧打胶及门套底端防水收口。'
      },
      {
        id: 's4-2',
        code: '4-2',
        title: '公卫：洁具品牌、台盆下方与左热右冷',
        priority: 'must',
        tip: '拍马桶/花洒/浴室柜/浴霸品牌；打手电拍台盆下存水弯与角阀；测冷热水是否左热右冷及马桶冲水。'
      },
      {
        id: 's4-3',
        code: '4-3',
        title: '公卫：管道井包管空鼓、地漏与左侧外窗',
        priority: 'must',
        tip: '敲击淋浴区与下角管道井瓷砖（空鼓贴标拍）；掀地漏盖板拍管内并倒水测坡度；拍外窗下口打胶。'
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
        tip: '空鼓锤敲淋浴墙地砖（空鼓贴标拍）；拍挡水条密封打胶、地漏内壁与倒水反光、外窗密封。'
      },
      {
        id: 's4-6',
        code: '4-6',
        title: '双卫吊顶检修口内部（查楼上管根渗漏）',
        priority: 'optional',
        tip: '如铝扣板或检修口方便打开，伸手机开闪光灯往上拍楼上排水管及管根，看有无水渍或滴水。'
      }
    ]
  },
  {
    id: 's5',
    code: '05',
    shortName: '5 三卧/飘窗',
    folderName: '05_三间卧室飘窗与小阳台',
    title: '阶段 5：下方三间卧室 + 双飘窗 + 右下角小阳台',
    duration: '约 12 分钟',
    summary: '按“左下主卧 → 下中次卧 → 右下转角次卧与小阳台”顺时针推进，重点防边户飘窗渗水、转角开裂和地板异响。',
    slots: [
      {
        id: 's5-1',
        code: '5-1',
        title: '主卧（左下）：房间全景与门/开关/地板',
        priority: 'must',
        tip: '门口及对角各拍全景；踩全屋木地板（响/软贴标拍）；试双控开关并用相位仪测床头插座。'
      },
      {
        id: 's5-2',
        code: '5-2',
        title: '主卧飘窗：顶角防渗、石材台面与窗户五金',
        priority: 'must',
        tip: '重点抬头拍飘窗顶板与左右墙角（看水渍结露）；拍石材裂缝/打胶、窗扇执手及玻璃 3C 标。'
      },
      {
        id: 's5-3',
        code: '5-3',
        title: '中间次卧（下中）：全景、侧光墙面与地板',
        priority: 'must',
        tip: '拍门口全景 + 侧光主墙平整度 + 门套与地板交界收口；踩地板听异响，床头插座测相位。'
      },
      {
        id: 's5-4',
        code: '5-4',
        title: '中间次卧飘窗：顶角防渗、台面与窗框打胶',
        priority: 'must',
        tip: '与主卧同标准：拍飘窗顶部及两侧转角、台面接缝、窗框密封胶条与排水孔。'
      },
      {
        id: 's5-5',
        code: '5-5',
        title: '右下角次卧：全景、右侧外窗与转角外墙',
        priority: 'must',
        tip: '该房双面外墙，重点拍右侧外窗密封及剪力墙转角有无竖向/斜向裂缝，兼查地板与插座。'
      },
      {
        id: 's5-6',
        code: '5-6',
        title: '右下角小阳台：推拉门、立管地漏与护栏',
        priority: 'must',
        tip: '拍小阳台全景、右上角立管/地漏根部（掀盖拍+倒水看流向）、栏杆固定点与顶面防渗。'
      }
    ]
  },
  {
    id: 's6',
    code: '06',
    shortName: '6 净高/收尾',
    folderName: '06_净高复核与现场收尾',
    title: '阶段 6：净高尺寸复核与整改单留底',
    duration: '约 5 分钟',
    summary: '记录关键空间实测净高与家电预留尺寸，拍下现场填写的整改单留底，最后点击底部“导出回流”。',
    slots: [
      {
        id: 's6-1',
        code: '6-1',
        title: '卷尺/测距仪净高实测读数',
        priority: 'optional',
        tip: '挑客厅、主卧或觉得偏矮的区域拍下卷尺读数，并在下方“实测尺寸记录”中填好数值。'
      },
      {
        id: 's6-2',
        code: '6-2',
        title: '开放日现场整改单/问题记录表留底',
        priority: 'must',
        tip: '离开前把现场签字的整改单拍一张高清照留底，方便正式交付时逐条复验销项。'
      }
    ]
  }
];

// 交互式户型图分区映射到 Stage ID
export const FLOORPLAN_ZONES = [
  { id: 'z_entry', stageId: 's1', label: '玄关', x: 96, y: 158, w: 48, h: 28 },
  { id: 'z_nbed', stageId: 's1', label: '上方次卧', x: 96, y: 42, w: 86, h: 100 },
  { id: 'z_kitchen', stageId: 's2', label: '厨房', x: 184, y: 66, w: 88, h: 86 },
  { id: 'z_equip', stageId: 's2', label: '设备\n平台', x: 274, y: 66, w: 48, h: 88, labelDy: 10 },
  { id: 'z_living', stageId: 's3', label: '餐客厅', x: 148, y: 154, w: 124, h: 170 },
  { id: 'z_rbalc', stageId: 's3', label: '右侧\n长阳台', x: 274, y: 156, w: 48, h: 168, labelDy: -4 },
  { id: 'z_pbath', stageId: 's4', label: '公卫', x: 96, y: 188, w: 50, h: 78, labelDy: -6 },
  { id: 'z_mbath', stageId: 's4', label: '主卫', x: 40, y: 270, w: 100, h: 58 },
  { id: 'z_mbed', stageId: 's5', label: '主卧', x: 40, y: 330, w: 122, h: 146, labelDy: -10 },
  { id: 'z_cbed', stageId: 's5', label: '下中次卧', x: 164, y: 344, w: 72, h: 132, labelDy: -10 },
  { id: 'z_rbed', stageId: 's5', label: '右下次卧', x: 238, y: 326, w: 84, h: 150, labelDy: -16 }
];
