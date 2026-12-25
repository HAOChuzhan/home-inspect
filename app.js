import {
  STAGES,
  ISSUE_TAGS,
  DEFAULT_MEASUREMENTS,
  MEASUREMENT_GROUPS,
  FLOORPLAN_ZONES,
  OPENING_TASKS,
  CLOSING_TASKS
} from './data.js';
import {
  getAllPhotos,
  addPhoto,
  updatePhoto,
  deletePhoto,
  getAllSlotStates,
  saveSlotState,
  getAllCustomSlots,
  saveCustomSlot,
  deleteCustomSlot,
  getKV,
  setKV,
  clearAllData
} from './db.js';
import { buildZipBlob } from './zip.js';

const state = {
  currentStageId: 's0',
  filter: 'all', // all | todo | issue
  mapCollapsed: false,
  showFurniture: true,
  photos: [],
  slotStates: {},
  customSlots: [],
  measurements: {},
  generalNote: '',
  ritualDone: {}, // { open_power: true, ... }
  acTimerStart: null, // timestamp ms or null
  settings: {
    projectLabel: '首次开放日验房记录',
    quality: 'hd' // hd | uhd | raw
  },
  lightboxPhotoId: null,
  lastExportedZip: null
};

// Annotation drawing state inside Lightbox
const anno = {
  active: false,
  tool: 'pen', // pen | arrow
  strokes: [], // Array<{ tool: 'pen'|'arrow', points: Array<{x,y}> }>
  current: null,
  drawing: false
};

const thumbUrlCache = new Map();
let lightboxFullUrl = null;
let toastTimer = null;
let timerInterval = null;

// --- Helpers ---

function $(id) {
  return document.getElementById(id);
}

function showToast(msg, duration = 2400) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeFileSegment(str = '') {
  return String(str)
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 42) || '未命名';
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatElapsed(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function fileTimestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function getStageSlots(stageId) {
  const stage = STAGES.find((s) => s.id === stageId);
  if (!stage) return [];
  const customs = state.customSlots.filter((c) => c.stageId === stageId);
  return [...stage.slots, ...customs];
}

function getAllSlots() {
  return STAGES.flatMap((s) => getStageSlots(s.id).map((slot) => ({ ...slot, stageId: s.id })));
}

function getSlotPhotos(slotId) {
  return state.photos.filter((p) => p.slotId === slotId);
}

function getSlotState(slotId) {
  return state.slotStates[slotId] || { slotId, checked: false, tags: [], note: '' };
}

function hasProblemTags(slotState) {
  return (slotState.tags || []).some((t) => t !== 'ok');
}

function isSlotDefective(slotId) {
  const st = getSlotState(slotId);
  const photos = getSlotPhotos(slotId);
  return hasProblemTags(st) || Boolean(st.note && st.note.trim()) || photos.some((p) => p.annotated);
}

function getThumbUrl(photo) {
  if (thumbUrlCache.has(photo.id)) return thumbUrlCache.get(photo.id);
  const blob = photo.thumbBlob || photo.blob;
  const url = URL.createObjectURL(blob);
  thumbUrlCache.set(photo.id, url);
  return url;
}

function revokeThumbUrl(photoId) {
  const url = thumbUrlCache.get(photoId);
  if (url) {
    URL.revokeObjectURL(url);
    thumbUrlCache.delete(photoId);
  }
}

function getStageMetrics(stageId) {
  const slots = getStageSlots(stageId);
  let doneCount = 0;
  let photoCount = 0;
  let issueCount = 0;
  for (const slot of slots) {
    const photos = getSlotPhotos(slot.id);
    const st = getSlotState(slot.id);
    photoCount += photos.length;
    if (st.checked || photos.length > 0) doneCount++;
    if (hasProblemTags(st)) issueCount++;
  }
  return { total: slots.length, doneCount, photoCount, issueCount };
}

function getGlobalMetrics() {
  const allSlots = getAllSlots();
  let doneCount = 0;
  let issueCount = 0;
  let defectSlotsCount = 0;
  let defectPhotosCount = 0;
  let totalBytes = 0;
  for (const slot of allSlots) {
    const photos = getSlotPhotos(slot.id);
    const st = getSlotState(slot.id);
    if (st.checked || photos.length > 0) doneCount++;
    if (hasProblemTags(st)) issueCount++;
    if (isSlotDefective(slot.id)) {
      defectSlotsCount++;
      defectPhotosCount += photos.length;
    }
  }
  for (const p of state.photos) {
    totalBytes += (p.blob?.size || 0) + (p.thumbBlob?.size || 0);
  }
  return {
    totalSlots: allSlots.length,
    doneCount,
    photoCount: state.photos.length,
    issueCount,
    defectSlotsCount,
    defectPhotosCount,
    totalBytes
  };
}

// --- Image Processing ---

function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function resizeImageToBlob(img, maxSide, quality) {
  return new Promise((resolve, reject) => {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    let targetW = srcW;
    let targetH = srcH;
    if (maxSide && Math.max(srcW, srcH) > maxSide) {
      const ratio = maxSide / Math.max(srcW, srcH);
      targetW = Math.round(srcW * ratio);
      targetH = Math.round(srcH * ratio);
    }
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, targetW, targetH);
    canvas.toBlob(
      (blob) => {
        canvas.width = 0;
        canvas.height = 0;
        if (!blob) reject(new Error('Canvas 导出失败'));
        else resolve({ blob, width: targetW, height: targetH });
      },
      'image/jpeg',
      quality
    );
  });
}

async function processPhotoFile(file) {
  const img = await loadImageFromBlob(file);
  const thumb = await resizeImageToBlob(img, 360, 0.74);

  const mode = state.settings.quality;
  if (mode === 'raw') {
    return {
      blob: file,
      thumbBlob: thumb.blob,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      ext: (file.name && file.name.toLowerCase().endsWith('.png')) ? 'png' : 'jpg'
    };
  }
  const maxSide = mode === 'uhd' ? 3200 : 2048;
  const quality = mode === 'uhd' ? 0.9 : 0.88;
  const full = await resizeImageToBlob(img, maxSide, quality);
  return {
    blob: full.blob,
    thumbBlob: thumb.blob,
    width: full.width,
    height: full.height,
    ext: 'jpg'
  };
}

async function handleFilesForSlot(stageId, slotId, files) {
  const list = Array.from(files || []).filter(
    (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)
  );
  if (!list.length) return;

  showToast(`正在处理 ${list.length} 张照片...`, 6000);
  let added = 0;

  for (const file of list) {
    try {
      const processed = await processPhotoFile(file);
      const record = {
        id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        stageId,
        slotId,
        blob: processed.blob,
        thumbBlob: processed.thumbBlob,
        width: processed.width,
        height: processed.height,
        ext: processed.ext,
        caption: '',
        annotated: false,
        createdAt: Date.now()
      };
      await addPhoto(record);
      state.photos.push(record);
      added++;
    } catch (err) {
      console.error('Photo process error:', err);
      showToast('有照片格式暂不支持或读取失败，请用相册 JPG/JPEG 重试', 3200);
    }
  }

  if (added > 0) {
    const st = { ...getSlotState(slotId), slotId, checked: true };
    state.slotStates[slotId] = st;
    await saveSlotState(st);
    renderAll();
    showToast(`已保存 ${added} 张照片（点缩略图可红圈标注）`);
  }
}

// --- AC / Water Timer ---

function updateTimerUI() {
  const badge = $('headerTimerBadge');
  if (!state.acTimerStart) {
    badge.classList.add('hidden');
  } else {
    const elapsed = Date.now() - state.acTimerStart;
    const isReady = elapsed >= 30 * 60 * 1000;
    badge.classList.remove('hidden');
    badge.classList.toggle('ready', isReady);
    badge.textContent = isReady
      ? `✅ 空调 ${formatElapsed(elapsed)}`
      : `⏱ 空调 ${formatElapsed(elapsed)}`;
  }

  const stripText = $('ritualTimerText');
  if (stripText) {
    if (!state.acTimerStart) {
      stripText.className = 'timer-text';
      stripText.textContent = '⏱ 空调制冷计时未启动（建议开机满 30 分钟后复查冷凝水）';
    } else {
      const elapsed = Date.now() - state.acTimerStart;
      const isReady = elapsed >= 30 * 60 * 1000;
      stripText.className = `timer-text ${isReady ? 'ready' : ''}`;
      stripText.textContent = isReady
        ? `✅ 空调已连续运行 ${formatElapsed(elapsed)}，现在可去复查冷凝水滴漏！`
        : `⏱ 空调已连续运行 ${formatElapsed(elapsed)} / 建议满 30:00 后复查`;
    }
  }
}

// --- Detailed Architectural SVG Floorplan + Furniture Layout ---

function getZoneFill(stageId) {
  const m = getStageMetrics(stageId);
  if (m.issueCount > 0) return '#FCDFD6';
  if (m.total > 0 && m.doneCount >= m.total) return '#D9F2E5';
  if (m.doneCount > 0 || m.photoCount > 0) return '#FEF0D6';
  return '#F2F0E8';
}

function buildFurnitureSvg() {
  const fStroke = '#7C6D58';
  const fFill = 'rgba(255, 253, 248, 0.72)';
  const cabFill = 'rgba(235, 226, 210, 0.78)';

  return `
    <g class="fp-furniture" stroke="${fStroke}" stroke-width="0.9" fill="${fFill}">
      <!-- ===== 1. 上方次卧（1.5m床 + 北窗书桌 + 满墙衣柜） ===== -->
      <!-- 北窗书桌 -->
      <rect x="122" y="43" width="60" height="12" rx="1.5" fill="${cabFill}"/>
      <text x="152" y="51.5" class="fp-furn-label">书桌</text>
      <!-- 1.5m 床（靠左墙，留足上方标注带） -->
      <rect x="112" y="88" width="56" height="42" rx="2"/>
      <rect x="114" y="92" width="11" height="15" rx="2"/>
      <rect x="114" y="111" width="11" height="15" rx="2"/>
      <line x1="132" y1="88" x2="132" y2="130" stroke-dasharray="2,2"/>
      <text x="149" y="111.5" class="fp-furn-label">1.5m床</text>
      <!-- 床头柜 -->
      <rect x="112" y="133" width="14" height="14" rx="1.5" fill="${cabFill}"/>
      <!-- 右侧满墙衣柜 -->
      <rect x="193" y="48" width="17" height="78" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <line x1="193" y1="74" x2="210" y2="74" stroke-width="0.6"/>
      <line x1="193" y1="100" x2="210" y2="100" stroke-width="0.6"/>
      <text x="201.5" y="89.5" class="fp-furn-label">衣柜</text>

      <!-- ===== 2. 玄关（嵌入式鞋柜 / 强弱电箱位） ===== -->
      <rect x="114" y="154" width="52" height="12" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="140" y="162.5" class="fp-furn-label">鞋柜/电箱</text>

      <!-- ===== 3. 厨房（L/U型橱柜 + 窗下水槽 + 燃气灶 + 冰箱位） ===== -->
      <!-- 顶部与右侧连体操作台 -->
      <path d="M 215 69 L 313 69 L 313 150 L 293 150 L 293 88 L 215 88 Z" fill="${cabFill}"/>
      <!-- 窗下双槽水槽 -->
      <rect x="244" y="72" width="38" height="13" rx="2" fill="#FFFFFF"/>
      <line x1="263" y1="72" x2="263" y2="85" stroke-width="0.7"/>
      <circle cx="253" cy="78.5" r="1.4" fill="${fStroke}"/>
      <circle cx="273" cy="78.5" r="1.4" fill="${fStroke}"/>
      <!-- 右侧双头燃气灶（邻近烟道） -->
      <rect x="295.5" y="95" width="15" height="34" rx="2" fill="#FFFFFF"/>
      <circle cx="303" cy="104" r="4.2" fill="none"/>
      <circle cx="303" cy="120" r="4.2" fill="none"/>
      <!-- 左侧双开门冰箱位 -->
      <rect x="216" y="94" width="28" height="26" rx="2" fill="${cabFill}"/>
      <line x1="216" y1="107" x2="244" y2="107" stroke-width="0.6"/>
      <text x="230" y="109.5" class="fp-furn-label">冰箱</text>

      <!-- ===== 4. 设备平台（空调外机位） ===== -->
      <rect x="342" y="76" width="27" height="38" rx="2" fill="rgba(255,255,255,0.65)" stroke-dasharray="3,2"/>
      <circle cx="355.5" cy="95" r="9" fill="none" stroke-width="0.8"/>
      <text x="355.5" y="97.5" class="fp-furn-label">外机</text>

      <!-- ===== 5. 餐厅（靠公卫墙餐边柜 + 6人长餐桌） ===== -->
      <rect x="172" y="196" width="16" height="68" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="180" y="232" class="fp-furn-label" transform="rotate(-90 180 232)">餐边柜</text>
      <!-- 餐桌 + 6把餐椅 -->
      <rect x="216" y="186" width="66" height="36" rx="3"/>
      <text x="249" y="206.5" class="fp-furn-label">6人餐桌</text>
      <rect x="223" y="179" width="14" height="5" rx="1.5"/>
      <rect x="242" y="179" width="14" height="5" rx="1.5"/>
      <rect x="261" y="179" width="14" height="5" rx="1.5"/>
      <rect x="223" y="224" width="14" height="5" rx="1.5"/>
      <rect x="242" y="224" width="14" height="5" rx="1.5"/>
      <rect x="261" y="224" width="14" height="5" rx="1.5"/>

      <!-- ===== 6. 客厅（横厅式：沙发面朝下方实墙电视柜，左留过道、右通阳台） ===== -->
      <!-- 四人位 + 贵妃榻 L 型沙发 -->
      <path d="M 206 270 L 298 270 L 298 312 L 274 312 L 274 296 L 206 296 Z" rx="3"/>
      <line x1="206" y1="276" x2="298" y2="276" stroke-width="0.7"/>
      <line x1="236" y1="276" x2="236" y2="296" stroke-width="0.6"/>
      <line x1="274" y1="276" x2="274" y2="296" stroke-width="0.6"/>
      <text x="242" y="289" class="fp-furn-label">大沙发</text>
      <!-- 茶几 -->
      <rect x="220" y="308" width="44" height="20" rx="4"/>
      <text x="242" y="320.5" class="fp-furn-label">茶几</text>
      <!-- 下方实墙电视柜 + 电视 -->
      <rect x="208" y="348" width="90" height="13" rx="1.5" fill="${cabFill}"/>
      <line x1="226" y1="358" x2="280" y2="358" stroke="#1B232A" stroke-width="2"/>
      <text x="253" y="356" class="fp-furn-label">电视柜</text>

      <!-- ===== 7. 右侧长阳台（绿植 + 晾衣区 + 下端双立管旁洗烘家政柜） ===== -->
      <!-- 上端绿植与休闲椅 -->
      <circle cx="356" cy="186" r="7" fill="rgba(166, 214, 179, 0.5)"/>
      <rect x="334" y="200" width="26" height="20" rx="5"/>
      <!-- 顶装电动晾衣架虚线框 -->
      <rect x="332" y="268" width="26" height="39" rx="2" fill="none" stroke-dasharray="3,2" stroke-width="0.7"/>
      <line x1="339" y1="272" x2="339" y2="303" stroke-width="0.6"/>
      <line x1="351" y1="272" x2="351" y2="303" stroke-width="0.6"/>
      <text x="345" y="290" class="fp-furn-label">晾衣区</text>
      <!-- 下端双立管旁：洗烘一体 + 家政洗手台 -->
      <rect x="340" y="314" width="31" height="46" rx="1.5" fill="${cabFill}"/>
      <circle cx="355.5" cy="328" r="7.5" fill="#FFFFFF"/>
      <text x="355.5" y="349" class="fp-furn-label">洗烘/柜</text>

      <!-- ===== 8. 公卫（浴室柜 + 马桶 + 淋浴房） ===== -->
      <rect x="111" y="197" width="38" height="15" rx="1.5" fill="${cabFill}"/>
      <ellipse cx="130" cy="204.5" rx="9" ry="5" fill="#FFFFFF"/>
      <!-- 马桶 -->
      <rect x="111" y="220" width="7" height="14" rx="1"/>
      <ellipse cx="124" cy="227" rx="7" ry="5.5"/>
      <!-- 淋浴房与地漏交叉线 -->
      <rect x="128" y="252" width="39" height="37" fill="rgba(230,243,242,0.45)" stroke-dasharray="2,2"/>
      <line x1="132" y1="256" x2="163" y2="285" stroke-width="0.5" opacity="0.5"/>
      <line x1="163" y1="256" x2="132" y2="285" stroke-width="0.5" opacity="0.5"/>

      <!-- ===== 9. 主卫（左淋浴 + 中智能马桶 + 右浴室柜） ===== -->
      <rect x="49" y="295" width="38" height="65" fill="rgba(230,243,242,0.45)" stroke-dasharray="2,2"/>
      <line x1="53" y1="299" x2="83" y2="356" stroke-width="0.5" opacity="0.5"/>
      <line x1="83" y1="299" x2="53" y2="356" stroke-width="0.5" opacity="0.5"/>
      <!-- 马桶 -->
      <rect x="97" y="295" width="16" height="7" rx="1"/>
      <ellipse cx="105" cy="309" rx="6.5" ry="8"/>
      <!-- 浴室柜 -->
      <rect x="122" y="295" width="39" height="17" rx="1.5" fill="${cabFill}"/>
      <ellipse cx="141.5" cy="303.5" rx="10" ry="5" fill="#FFFFFF"/>

      <!-- ===== 10. 主卧（1.8m床 + 双床头柜 + 右墙满墙大衣柜 + 梳妆台 + 飘窗） ===== -->
      <!-- 床头柜上/下 -->
      <rect x="50" y="392" width="15" height="14" rx="1.5" fill="${cabFill}"/>
      <rect x="50" y="482" width="15" height="14" rx="1.5" fill="${cabFill}"/>
      <!-- 1.8m 主卧大床 -->
      <rect x="50" y="409" width="76" height="70" rx="2.5"/>
      <rect x="53" y="415" width="14" height="24" rx="2"/>
      <rect x="53" y="447" width="14" height="24" rx="2"/>
      <line x1="76" y1="409" x2="76" y2="479" stroke-dasharray="2.5,2"/>
      <text x="98" y="447" class="fp-furn-label">1.8m大床</text>
      <!-- 右侧整面大衣柜 -->
      <rect x="169" y="374" width="19" height="122" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <line x1="169" y1="404" x2="188" y2="404" stroke-width="0.6"/>
      <line x1="169" y1="435" x2="188" y2="435" stroke-width="0.6"/>
      <line x1="169" y1="465" x2="188" y2="465" stroke-width="0.6"/>
      <text x="178.5" y="438" class="fp-furn-label" transform="rotate(-90 178.5 438)">满墙大衣柜</text>
      <!-- 靠飘窗梳妆台 -->
      <rect x="130" y="484" width="34" height="15" rx="1.5" fill="${cabFill}"/>
      <text x="147" y="494" class="fp-furn-label">梳妆台</text>

      <!-- ===== 11. 下中次卧（顶部衣柜 + 1.5m床 + 书桌 + 飘窗） ===== -->
      <rect x="193" y="382" width="46" height="14" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="216" y="391.5" class="fp-furn-label">衣柜</text>
      <!-- 1.5m 床 -->
      <rect x="193" y="432" width="52" height="60" rx="2"/>
      <rect x="196" y="436" width="12" height="21" rx="2"/>
      <rect x="196" y="463" width="12" height="21" rx="2"/>
      <line x1="214" y1="432" x2="214" y2="492" stroke-dasharray="2,2"/>
      <text x="229" y="465" class="fp-furn-label">1.5m床</text>
      <!-- 床头柜 & 靠窗小桌 -->
      <rect x="193" y="414" width="14" height="14" rx="1.5" fill="${cabFill}"/>
      <rect x="256" y="460" width="17" height="38" rx="1.5" fill="${cabFill}"/>
      <text x="264.5" y="481" class="fp-furn-label" transform="rotate(-90 264.5 481)">书桌</text>

      <!-- ===== 12. 右下次卧（头朝上1.5m床 + 左墙衣柜 + 右窗书桌 + 小阳台） ===== -->
      <!-- 左墙衣柜 -->
      <rect x="279" y="386" width="17" height="84" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="287.5" y="430" class="fp-furn-label" transform="rotate(-90 287.5 430)">衣柜</text>
      <!-- 头朝上 1.5m 床（背靠客厅实墙，面朝小阳台） -->
      <rect x="303" y="368" width="50" height="64" rx="2"/>
      <rect x="308" y="371" width="18" height="12" rx="2"/>
      <rect x="330" y="371" width="18" height="12" rx="2"/>
      <line x1="303" y1="391" x2="353" y2="391" stroke-dasharray="2,2"/>
      <text x="328" y="413" class="fp-furn-label">1.5m床</text>
      <!-- 床头柜 & 右窗书桌 -->
      <rect x="356" y="368" width="15" height="15" rx="1.5" fill="${cabFill}"/>
      <rect x="356" y="436" width="15" height="42" rx="1.5" fill="${cabFill}"/>
      <text x="363.5" y="459" class="fp-furn-label" transform="rotate(-90 363.5 459)">书桌</text>
      <!-- 小阳台花架/休闲椅 -->
      <rect x="281" y="504" width="32" height="24" rx="2" fill="${cabFill}"/>
      <text x="297" y="518.5" class="fp-furn-label">花架/柜</text>
      <circle cx="348" cy="520" r="8" fill="rgba(166, 214, 179, 0.45)"/>
    </g>
  `;
}

function renderFloorplanSvg() {
  const svg = $('floorplanSvg');

  const zonesFillSvg = FLOORPLAN_ZONES.map((z) => {
    const isActive = z.stageId === state.currentStageId;
    const fill = getZoneFill(z.stageId);
    const stroke = isActive ? '#0F6E6E' : '#BFB9AA';
    const strokeW = isActive ? 2.6 : 1;
    return `
      <rect
        class="fp-zone"
        data-stage="${z.stageId}"
        x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}"
        rx="3"
        fill="${fill}"
        stroke="${stroke}"
        stroke-width="${strokeW}"
      />
    `;
  }).join('');

  const labelsSvg = FLOORPLAN_ZONES.map((z) => {
    const lines = z.label.split('\n');
    const cx = z.labelX || (z.x + z.w / 2);
    const cy = z.labelY || (z.y + z.h / 2);
    const m = getStageMetrics(z.stageId);
    const labelTspans = lines
      .map((line, i) => `<tspan x="${cx}" dy="${i === 0 ? 0 : 13}">${escapeHtml(line)}</tspan>`)
      .join('');
    const showCount = z.h >= 58;
    const halo = 'paint-order="stroke" stroke="rgba(255,255,255,0.88)" stroke-width="3.2" stroke-linejoin="round"';
    return `
      <g style="pointer-events:none;">
        <text x="${cx}" y="${cy}" class="fp-label" ${halo}>${labelTspans}</text>
        ${showCount ? `<text x="${cx}" y="${cy + lines.length * 13 + 1}" class="fp-sub" ${halo}>${m.photoCount}图</text>` : ''}
      </g>
    `;
  }).join('');

  svg.innerHTML = `
    <rect x="0" y="0" width="440" height="600" rx="12" fill="#FCFBF8" />

    <!-- 四边工程总尺寸标注线（与原图 7500 / 9200 / 15150 一一对应） -->
    <g stroke="#52606D" stroke-width="0.95" fill="none" style="pointer-events:none;">
      <!-- 上方总宽 7500mm (7.50m)：x=118..384 -->
      <line x1="118" y1="20" x2="118" y2="45" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="384" y1="20" x2="384" y2="71" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="114" y1="26" x2="388" y2="26"/>
      <line x1="114" y1="30" x2="122" y2="22" stroke-width="1.3"/>
      <line x1="380" y1="30" x2="388" y2="22" stroke-width="1.3"/>
      <text x="251" y="19" class="fp-dim-text">7500 mm（上宽 7.50m）</text>

      <!-- 下方总宽 9200mm (9.20m)：x=56..384 -->
      <line x1="56" y1="552" x2="56" y2="578" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="384" y1="552" x2="384" y2="578" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="52" y1="572" x2="388" y2="572"/>
      <line x1="52" y1="576" x2="60" y2="568" stroke-width="1.3"/>
      <line x1="380" y1="576" x2="388" y2="568" stroke-width="1.3"/>
      <text x="220" y="588" class="fp-dim-text">9200 mm（下宽 9.20m · 双飘窗 + 小阳台）</text>

      <!-- 左侧总进深 15150mm (15.15m)：y=50..548 -->
      <line x1="20" y1="50" x2="113" y2="50" stroke-dasharray="2,2" opacity="0.55"/>
      <line x1="20" y1="548" x2="52" y2="548" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="26" y1="46" x2="26" y2="552"/>
      <line x1="22" y1="54" x2="30" y2="46" stroke-width="1.3"/>
      <line x1="22" y1="552" x2="30" y2="544" stroke-width="1.3"/>
      <text x="17" y="299" class="fp-dim-text" transform="rotate(-90 17 299)">15150 mm（总进深 15.15m）</text>

      <!-- 右侧总进深 15150mm (15.15m)：y=50..548 -->
      <line x1="388" y1="50" x2="418" y2="50" stroke-dasharray="2,2" opacity="0.55"/>
      <line x1="388" y1="548" x2="418" y2="548" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="412" y1="46" x2="412" y2="552"/>
      <line x1="408" y1="54" x2="416" y2="46" stroke-width="1.3"/>
      <line x1="408" y1="552" x2="416" y2="544" stroke-width="1.3"/>
      <text x="424" y="299" class="fp-dim-text" transform="rotate(90 424 299)">15150 mm（15.15m）</text>
    </g>

    <!-- 房间点击底色层 -->
    ${zonesFillSvg}

    <!-- 精细家具与柜体参考层（相对原坐标平移 +10, +10 留出标尺边距） -->
    ${state.showFurniture ? `<g transform="translate(10, 10)">${buildFurnitureSvg()}</g>` : ''}

    <!-- 建筑结构细节层（飘窗、阳台、立管、烟道、门窗、剪力墙） -->
    <g transform="translate(10, 10)" style="pointer-events:none;">
      <!-- 入户门外开弧线 -->
      <path d="M 108 158 A 30 30 0 0 0 78 188 L 108 188" fill="none" stroke="#0F6E6E" stroke-width="1.8" stroke-dasharray="3,2"/>
      <text x="58" y="177" class="fp-sub" fill="#0F6E6E" font-weight="700">入户门</text>

      <!-- 室内门开启弧线示意 -->
      <path d="M 184 152 A 24 24 0 0 1 208 128 L 208 152" fill="none" stroke="#8C8678" stroke-width="0.9" stroke-dasharray="2,2"/>
      <path d="M 170 202 A 22 22 0 0 0 148 224 L 170 224" fill="none" stroke="#8C8678" stroke-width="0.9" stroke-dasharray="2,2"/>
      <path d="M 106 364 A 22 22 0 0 1 128 342 L 128 364" fill="none" stroke="#8C8678" stroke-width="0.9" stroke-dasharray="2,2"/>
      <path d="M 244 380 A 24 24 0 0 0 268 404 L 268 380" fill="none" stroke="#8C8678" stroke-width="0.9" stroke-dasharray="2,2"/>

      <!-- 双线外窗示意 -->
      <g stroke="#0F6E6E" stroke-width="2.4" opacity="0.65">
        <line x1="126" y1="40" x2="194" y2="40"/>
        <line x1="236" y1="66" x2="296" y2="66"/>
        <line x1="108" y1="226" x2="108" y2="262"/>
        <line x1="54" y1="292" x2="94" y2="292"/>
        <line x1="374" y1="392" x2="374" y2="458"/>
      </g>
      <!-- 阳台推拉门轨道线 -->
      <line x1="316" y1="176" x2="316" y2="350" stroke="#0F6E6E" stroke-width="2" stroke-dasharray="6,3" opacity="0.7"/>
      <line x1="280" y1="486" x2="370" y2="486" stroke="#0F6E6E" stroke-width="2" stroke-dasharray="6,3" opacity="0.7"/>
      <!-- 设备平台外百叶 -->
      <line x1="374" y1="72" x2="374" y2="164" stroke="#52606D" stroke-width="2" stroke-dasharray="2,2"/>

      <!-- 设备平台方形烟道/立管 -->
      <rect x="319" y="76" width="16" height="16" fill="#FFFFFF" stroke="#1B232A" stroke-width="1.2"/>
      <circle cx="327" cy="84" r="4" fill="none" stroke="#1B232A" stroke-width="1"/>

      <!-- 右侧长阳台下端双立管/地漏 -->
      <circle cx="324" cy="354" r="3.8" fill="#FFFFFF" stroke="#0F6E6E" stroke-width="1.4"/>
      <circle cx="334" cy="354" r="3.8" fill="#FFFFFF" stroke="#0F6E6E" stroke-width="1.4"/>

      <!-- 公卫下角管道井 -->
      <rect x="109" y="268" width="14" height="23" fill="#DEDAD0" stroke="#52606D" stroke-width="1"/>

      <!-- 飘窗分隔线与标注 -->
      <line x1="52" y1="506" x2="188" y2="506" stroke="#8C8678" stroke-width="1.2" stroke-dasharray="4,2"/>
      <text x="120" y="525" class="fp-sub">主卧飘窗</text>
      <line x1="192" y1="506" x2="274" y2="506" stroke="#8C8678" stroke-width="1.2" stroke-dasharray="4,2"/>
      <text x="233" y="525" class="fp-sub">次卧飘窗</text>
      <!-- 下方飘窗外框玻璃 -->
      <line x1="56" y1="538" x2="274" y2="538" stroke="#0F6E6E" stroke-width="2.6" opacity="0.65"/>

      <!-- 右下小阳台右上角立管/地漏与标注 -->
      <circle cx="364" cy="496" r="3.8" fill="#FFFFFF" stroke="#0F6E6E" stroke-width="1.4"/>
      <text x="328" y="502" class="fp-sub">小阳台</text>

      <!-- 主要承重黑剪力墙 -->
      <path d="M 108 40 L 126 40 M 194 40 L 212 40 L 212 66 M 108 40 L 108 152 M 316 66 L 316 114 M 316 364 L 374 364 M 374 364 L 374 392 M 374 458 L 374 486 M 46 364 L 46 506 L 56 506 M 164 292 L 164 364 M 276 486 L 276 538"
        fill="none" stroke="#1B232A" stroke-width="3.2" stroke-linecap="square"/>
    </g>

    <!-- 房间名称与照片数标签（最顶层带白色描边防遮挡） -->
    ${labelsSvg}
  `;
}

// --- Rendering ---

function renderGlobalHeader() {
  const m = getGlobalMetrics();
  const pct = m.totalSlots ? Math.round((m.doneCount / m.totalSlots) * 100) : 0;
  $('globalStats').textContent = `已完成 ${m.doneCount}/${m.totalSlots} 点位 · ${m.photoCount} 张照片 · ${m.issueCount} 处标错`;
  $('globalProgressFill').style.width = `${pct}%`;
  $('bottomSummary').textContent = `${m.photoCount} 张照片 · ${m.issueCount} 处问题 · ${formatBytes(m.totalBytes)}`;
  updateTimerUI();
}

function renderStageTabs() {
  const nav = $('stageTabs');
  nav.innerHTML = STAGES.map((stage) => {
    const m = getStageMetrics(stage.id);
    const active = stage.id === state.currentStageId ? 'active' : '';
    const dot = m.issueCount > 0 ? '<span class="tab-issue-dot" title="该阶段标有问题"></span>' : '';
    return `
      <button class="stage-tab ${active}" data-stage="${stage.id}" type="button">
        ${escapeHtml(stage.shortName)}
        <span class="tab-count">${m.photoCount}</span>
        ${dot}
      </button>
    `;
  }).join('');

  const activeBtn = nav.querySelector('.stage-tab.active');
  if (activeBtn) {
    activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}

function renderStageBanner() {
  const stage = STAGES.find((s) => s.id === state.currentStageId);
  if (!stage) return;
  $('stageBanner').innerHTML = `
    <div class="stage-banner-top">
      <h2>${escapeHtml(stage.title)}</h2>
      <span class="stage-duration">${escapeHtml(stage.duration)}</span>
    </div>
    <p>${escapeHtml(stage.summary)}</p>
  `;
}

function renderRitualSection() {
  const sec = $('ritualSection');
  const stageId = state.currentStageId;
  if (stageId !== 's0' && stageId !== 's6') {
    sec.classList.add('hidden');
    return;
  }

  const isOpening = stageId === 's0';
  const tasks = isOpening ? OPENING_TASKS : CLOSING_TASKS;
  const doneCount = tasks.filter((t) => state.ritualDone[t.id]).length;

  sec.classList.remove('hidden');
  sec.classList.toggle('ritual-closing', !isOpening);

  sec.innerHTML = `
    <div class="ritual-head">
      <h3>${isOpening ? '⚡ 进门前 2 分钟必做 3 件事（时间差测试）' : '✅ 离场前 2 分钟复查 3 件事'}</h3>
      <span class="pill ${doneCount === tasks.length ? 'pill-offline' : ''}">${doneCount}/${tasks.length}</span>
    </div>
    <div class="ritual-list">
      ${tasks
        .map((t) => {
          const checked = Boolean(state.ritualDone[t.id]);
          return `
            <label class="ritual-item ${checked ? 'done' : ''}">
              <input type="checkbox" data-ritual-id="${t.id}" ${checked ? 'checked' : ''} />
              <div class="ritual-item-body">
                <strong>${escapeHtml(t.title)}</strong>
                <span>${escapeHtml(t.hint)}</span>
              </div>
            </label>
          `;
        })
        .join('')}
    </div>
    <div class="timer-strip">
      <div class="timer-text" id="ritualTimerText"></div>
      <div class="timer-btns">
        <button class="btn btn-primary timer-btn" id="btnStartTimer" type="button">
          ${state.acTimerStart ? '重新计时' : '▶ 启动空调计时'}
        </button>
        ${state.acTimerStart ? '<button class="btn btn-ghost timer-btn" id="btnStopTimer" type="button">停止</button>' : ''}
      </div>
    </div>
  `;

  updateTimerUI();
}

function renderSlotCard(stageId, slot) {
  const photos = getSlotPhotos(slot.id);
  const st = getSlotState(slot.id);
  const isDone = st.checked || photos.length > 0;
  const hasIssue = hasProblemTags(st);
  const priorityBadge = slot.priority === 'must'
    ? '<span class="badge-priority badge-must">必拍</span>'
    : '<span class="badge-priority badge-optional">建议</span>';

  const thumbsHtml = photos.length
    ? `<div class="thumbs-grid">
        ${photos
          .map(
            (p, idx) => `
          <div class="thumb-item" data-photo-id="${p.id}">
            <img src="${getThumbUrl(p)}" alt="${escapeHtml(slot.title)} 照片 ${idx + 1}" loading="lazy" />
            ${p.annotated ? '<span class="thumb-anno-badge">红圈</span>' : ''}
            <span class="thumb-idx">#${idx + 1}</span>
            ${p.caption ? '<span class="thumb-caption-dot">注</span>' : ''}
          </div>
        `
          )
          .join('')}
      </div>`
    : '';

  const tagsHtml = ISSUE_TAGS.map((tag) => {
    const selected = (st.tags || []).includes(tag.id);
    const cls = selected ? `selected-${tag.severity}` : '';
    return `<button class="issue-tag ${cls}" data-slot-id="${slot.id}" data-tag-id="${tag.id}" type="button">${escapeHtml(tag.label)}</button>`;
  }).join('');

  return `
    <article class="slot-card ${isDone ? 'is-done' : ''} ${hasIssue ? 'has-issue' : ''}" data-slot-card="${slot.id}">
      <div class="slot-head">
        <div class="slot-title-wrap">
          <span class="slot-code">${escapeHtml(slot.code)}</span>
          <h3 class="slot-title">${escapeHtml(slot.title)}${priorityBadge}</h3>
        </div>
        <div class="slot-head-actions">
          ${slot.isCustom ? `<button class="del-custom-btn" data-del-custom="${slot.id}" type="button">删</button>` : ''}
          <button class="check-toggle ${isDone ? 'checked' : ''}" data-toggle-done="${slot.id}" type="button">
            ${isDone ? '✓ 已查' : '标为已查'}
          </button>
        </div>
      </div>

      ${slot.tip ? `<div class="slot-tip">${escapeHtml(slot.tip)}</div>` : ''}

      <div class="capture-row">
        <label class="capture-btn capture-camera">
          <span>📷 现场拍照</span>
          <input type="file" accept="image/*" capture="environment" data-capture-stage="${stageId}" data-capture-slot="${slot.id}" />
        </label>
        <label class="capture-btn capture-album">
          <span>🖼️ 相册多选</span>
          <input type="file" accept="image/*" multiple data-capture-stage="${stageId}" data-capture-slot="${slot.id}" />
        </label>
      </div>

      ${thumbsHtml}

      <div class="tags-wrap">${tagsHtml}</div>

      <textarea
        class="slot-note"
        rows="2"
        data-note-slot="${slot.id}"
        placeholder="现场备注（可点键盘麦克风语音输入，如：靠窗左下角瓷砖空鼓两块）"
      >${escapeHtml(st.note || '')}</textarea>
    </article>
  `;
}

function renderSlotsList() {
  const stageId = state.currentStageId;
  const allSlots = getStageSlots(stageId);
  const filtered = allSlots.filter((slot) => {
    const photos = getSlotPhotos(slot.id);
    const st = getSlotState(slot.id);
    if (state.filter === 'todo') return photos.length === 0 && !st.checked;
    if (state.filter === 'issue') return hasProblemTags(st);
    return true;
  });

  const container = $('slotsList');
  if (!filtered.length) {
    const msg = state.filter === 'todo'
      ? '本阶段所有点位都已拍照或标记完成！'
      : state.filter === 'issue'
        ? '本阶段目前没有标记任何问题。'
        : '暂无点位。';
    container.innerHTML = `<div class="empty-state">${msg}</div>`;
  } else {
    container.innerHTML = filtered.map((slot) => renderSlotCard(stageId, slot)).join('');
  }

  const mSec = $('measurementsSection');
  if (stageId === 's6') {
    mSec.classList.remove('hidden');
    renderMeasurements();
  } else {
    mSec.classList.add('hidden');
  }

  const idx = STAGES.findIndex((s) => s.id === stageId);
  $('btnPrevStage').disabled = idx <= 0;
  $('btnNextStage').textContent = idx >= STAGES.length - 1 ? '去导出回流包 →' : '下一阶段 →';
}

function renderGroupedMeasurementsInto(containerId, idPrefix) {
  const host = $(containerId);
  if (!host) return;
  host.innerHTML = MEASUREMENT_GROUPS.map((group) => `
    <div class="measure-group-block">
      <h3 class="measure-group-title">${escapeHtml(group.title)}</h3>
      <p class="measure-group-tip">${escapeHtml(group.tip)}</p>
      <div class="measurements-grid">
        ${group.items
          .map(
            (item) => `
          <div class="measure-item">
            <label for="${idPrefix}_${item.id}">
              ${escapeHtml(item.label)}
              <span>${escapeHtml(item.hint)}</span>
            </label>
            <input
              type="text"
              id="${idPrefix}_${item.id}"
              data-measure-id="${item.id}"
              value="${escapeHtml(state.measurements[item.id] || '')}"
              placeholder="${escapeHtml(item.placeholder)}"
            />
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `).join('');
}

function renderMeasurements() {
  renderGroupedMeasurementsInto('measurementsGrid', 's6');
  $('generalNoteInput').value = state.generalNote || '';
}

function buildSizesQuoteText() {
  const lines = [];
  lines.push(`# ${state.settings.projectLabel || '新房'} - 全屋定制初报价实测尺寸表`);
  lines.push('');
  lines.push('- 户型整体轮廓：上宽 7500 mm × 下宽 9200 mm × 进深 15150 mm（4室2厅2卫 + 双阳台 + 双飘窗）');
  lines.push(`- 整理时间：${formatTime(Date.now())}`);
  lines.push('');

  for (const group of MEASUREMENT_GROUPS) {
    lines.push(`## ${group.title}`);
    for (const item of group.items) {
      const val = (state.measurements[item.id] || '').trim() || '（待测）';
      lines.push(`- ${item.label}：${val}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

function renderAll() {
  renderGlobalHeader();
  renderStageTabs();
  renderFloorplanSvg();
  renderStageBanner();
  renderRitualSection();
  renderSlotsList();
}

// --- Report Builders (Markdown + Offline Illustrated HTML) & ZIP Export ---

function buildPhotoFilename(stage, slot, slotState, photo, idx) {
  const num = String(idx + 1).padStart(2, '0');
  const problemLabels = (slotState.tags || [])
    .filter((id) => id !== 'ok')
    .map((id) => ISSUE_TAGS.find((t) => t.id === id)?.label || id)
    .slice(0, 2);
  const annoSuffix = photo.annotated ? '_红圈' : '';
  const suffix = problemLabels.length ? `_[${sanitizeFileSegment(problemLabels.join('_'))}]` : '';
  const ext = photo.ext || 'jpg';
  return `${stage.folderName}/${sanitizeFileSegment(slot.code)}_${sanitizeFileSegment(slot.title)}_${num}${annoSuffix}${suffix}.${ext}`;
}

function collectExportScope(targetStageIds = null, onlyIssues = false) {
  const rawStages = targetStageIds
    ? STAGES.filter((s) => targetStageIds.includes(s.id))
    : STAGES;

  const scoped = [];
  for (const stage of rawStages) {
    let slots = getStageSlots(stage.id);
    if (onlyIssues) {
      slots = slots.filter((slot) => isSlotDefective(slot.id));
    }
    if (!onlyIssues || slots.length > 0) {
      scoped.push({ stage, slots });
    }
  }
  return scoped;
}

function buildMarkdownReport(targetStageIds = null, onlyIssues = false) {
  const scoped = collectExportScope(targetStageIds, onlyIssues);
  const lines = [];
  const label = state.settings.projectLabel || '新房开放日验房记录';
  const scopeText = onlyIssues
    ? '仅已标错/含备注项（房修整改专用）'
    : targetStageIds
      ? scoped.map((x) => x.stage.shortName).join('、')
      : '全屋 6 阶段';

  lines.push(`# ${label}`);
  lines.push('');
  lines.push(`- 导出时间：${formatTime(Date.now())}`);
  lines.push(`- 导出范围：${scopeText}`);
  if (state.acTimerStart) {
    lines.push(`- 空调制冷累计计时：${formatElapsed(Date.now() - state.acTimerStart)}`);
  }

  const problemEntries = [];
  for (const { stage, slots } of scoped) {
    for (const slot of slots) {
      if (isSlotDefective(slot.id)) {
        const st = getSlotState(slot.id);
        const tagLabels = (st.tags || [])
          .filter((id) => id !== 'ok')
          .map((id) => ISSUE_TAGS.find((t) => t.id === id)?.label || id);
        problemEntries.push({
          stage: stage.shortName,
          code: slot.code,
          title: slot.title,
          tags: tagLabels,
          note: (st.note || '').trim(),
          photoCount: getSlotPhotos(slot.id).length
        });
      }
    }
  }

  lines.push(`- 标记问题/备注项数：${problemEntries.length} 条`);
  lines.push('');

  if (problemEntries.length) {
    lines.push('## 一、现场标错与备注速览');
    lines.push('');
    for (const item of problemEntries) {
      const tagText = item.tags.length ? `[${item.tags.join(' / ')}] ` : '';
      const noteText = item.note ? ` —— 备注：${item.note}` : '';
      lines.push(`- **${item.stage} ${item.code} ${item.title}**：${tagText}（${item.photoCount} 张图）${noteText}`);
    }
    lines.push('');
  }

  const filledMeasures = DEFAULT_MEASUREMENTS.filter((m) => (state.measurements[m.id] || '').trim());
  if (!targetStageIds || targetStageIds.includes('s6')) {
    if (filledMeasures.length || (state.generalNote && state.generalNote.trim())) {
      lines.push('## 二、实测尺寸与全屋备注');
      lines.push('');
      for (const m of filledMeasures) {
        lines.push(`- **${m.label}**：${state.measurements[m.id].trim()}`);
      }
      if (state.generalNote && state.generalNote.trim()) {
        lines.push(`- **全屋现场总备注**：${state.generalNote.trim()}`);
      }
      lines.push('');
    }
  }

  lines.push('## 三、分阶段明细与照片清单');
  lines.push('');

  for (const { stage, slots } of scoped) {
    lines.push(`### ${stage.title}`);
    lines.push('');
    for (const slot of slots) {
      const photos = getSlotPhotos(slot.id);
      const st = getSlotState(slot.id);
      const tagLabels = (st.tags || []).map((id) => ISSUE_TAGS.find((t) => t.id === id)?.label || id);
      const status = st.checked || photos.length > 0 ? '已查' : '未查';
      lines.push(`- **${slot.code} ${slot.title}**（${status}，${photos.length} 张图）`);
      if (tagLabels.length) lines.push(`  - 标签：${tagLabels.join('、')}`);
      if (st.note && st.note.trim()) lines.push(`  - 备注：${st.note.trim()}`);
      photos.forEach((p, idx) => {
        const fname = buildPhotoFilename(stage, slot, st, p, idx);
        const cap = p.caption ? `（说明：${p.caption}）` : '';
        const annoFlag = p.annotated ? ' [已红圈标注]' : '';
        lines.push(`  - 照片 ${idx + 1}：${fname}${annoFlag}${cap}`);
      });
    }
    lines.push('');
  }

  return lines.join('\n');
}

function buildHtmlReport(targetStageIds = null, onlyIssues = false) {
  const scoped = collectExportScope(targetStageIds, onlyIssues);
  const label = state.settings.projectLabel || '新房开放日验房记录';
  const scopeText = onlyIssues
    ? '仅已标错/含备注项（房修整改专用）'
    : targetStageIds
      ? scoped.map((x) => x.stage.shortName).join('、')
      : '全屋 6 阶段全量记录';

  let totalPhotos = 0;
  let totalSlots = 0;
  let totalProblems = 0;
  const problemRows = [];

  for (const { stage, slots } of scoped) {
    for (const slot of slots) {
      totalSlots++;
      const photos = getSlotPhotos(slot.id);
      const st = getSlotState(slot.id);
      totalPhotos += photos.length;
      if (isSlotDefective(slot.id)) {
        totalProblems++;
        const tags = (st.tags || [])
          .filter((id) => id !== 'ok')
          .map((id) => ISSUE_TAGS.find((t) => t.id === id))
          .filter(Boolean);
        problemRows.push({ stage, slot, st, tags, photoCount: photos.length });
      }
    }
  }

  const filledMeasures = DEFAULT_MEASUREMENTS.filter((m) => (state.measurements[m.id] || '').trim());

  const ritualHtml = (!targetStageIds || targetStageIds.includes('s0') || targetStageIds.includes('s6'))
    ? `<section class="box">
        <h2>时间差复查状态（开局与离场）</h2>
        <div class="ritual-grid">
          ${[...OPENING_TASKS, ...CLOSING_TASKS]
            .map((t) => `<div class="r-item ${state.ritualDone[t.id] ? 'ok' : ''}">${state.ritualDone[t.id] ? '✓' : '○'} ${escapeHtml(t.title)}</div>`)
            .join('')}
        </div>
        ${state.acTimerStart ? `<p class="meta-note">空调连续制冷计时记录：${escapeHtml(formatElapsed(Date.now() - state.acTimerStart))}</p>` : ''}
      </section>`
    : '';

  const problemsHtml = problemRows.length
    ? `<section class="box">
        <h2>重点问题速览（${problemRows.length} 项）</h2>
        <table>
          <thead><tr><th>阶段/点位</th><th>标签</th><th>现场备注</th><th>照片</th></tr></thead>
          <tbody>
            ${problemRows
              .map(
                (r) => `<tr>
                  <td><strong>${escapeHtml(r.slot.code)} ${escapeHtml(r.slot.title)}</strong><div class="sub">${escapeHtml(r.stage.shortName)}</div></td>
                  <td>${r.tags.map((t) => `<span class="tag tag-${t.severity}">${escapeHtml(t.label)}</span>`).join(' ') || '<span class="sub">仅备注/红圈</span>'}</td>
                  <td>${escapeHtml(r.st.note || '-')}</td>
                  <td>${r.photoCount} 张</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
    : '';

  const measuresHtml = (filledMeasures.length || (state.generalNote && state.generalNote.trim()))
    ? `<section class="box">
        <h2>实测尺寸与全屋总备注</h2>
        ${filledMeasures.length
          ? `<table><tbody>${filledMeasures.map((m) => `<tr><th style="width:42%">${escapeHtml(m.label)}</th><td>${escapeHtml(state.measurements[m.id].trim())}</td></tr>`).join('')}</tbody></table>`
          : ''}
        ${state.generalNote && state.generalNote.trim() ? `<p class="note-block"><strong>全屋总备注：</strong>${escapeHtml(state.generalNote.trim())}</p>` : ''}
      </section>`
    : '';

  const stagesHtml = scoped
    .map(({ stage, slots }) => {
      const slotsHtml = slots
        .map((slot) => {
          const photos = getSlotPhotos(slot.id);
          const st = getSlotState(slot.id);
          const tags = (st.tags || [])
            .map((id) => ISSUE_TAGS.find((t) => t.id === id))
            .filter(Boolean);
          const photosGrid = photos.length
            ? `<div class="photo-grid">
                ${photos
                  .map((p, idx) => {
                    const relPath = buildPhotoFilename(stage, slot, st, p, idx);
                    const encodedPath = relPath.split('/').map(encodeURIComponent).join('/');
                    return `<figure>
                      <a href="./${encodedPath}" target="_blank">
                        <img src="./${encodedPath}" alt="${escapeHtml(slot.title)} #${idx + 1}" loading="lazy" />
                      </a>
                      <figcaption>#${idx + 1}${p.annotated ? ' [红圈标注]' : ''} ${escapeHtml(p.caption || '')}</figcaption>
                    </figure>`;
                  })
                  .join('')}
              </div>`
            : '<p class="sub">（本点位未附照片）</p>';

          return `<div class="slot ${hasProblemTags(st) ? 'slot-bad' : ''}">
            <div class="slot-head">
              <strong>${escapeHtml(slot.code)} ${escapeHtml(slot.title)}</strong>
              <div>${tags.map((t) => `<span class="tag tag-${t.severity}">${escapeHtml(t.label)}</span>`).join(' ')}</div>
            </div>
            ${st.note && st.note.trim() ? `<p class="note-block">备注：${escapeHtml(st.note.trim())}</p>` : ''}
            ${photosGrid}
          </div>`;
        })
        .join('');

      return `<section class="box">
        <h2>${escapeHtml(stage.title)}</h2>
        ${slotsHtml}
      </section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(label)} - 图文报告</title>
<style>
  body{margin:0;background:#F6F5F0;color:#1B232A;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.55;padding:20px 14px;}
  .wrap{max-width:960px;margin:0 auto;}
  .hero{background:#0F6E6E;color:#fff;padding:20px 22px;border-radius:14px;margin-bottom:16px;}
  .hero h1{margin:0 0 6px;font-size:22px;}
  .hero p{margin:2px 0;font-size:13.5px;opacity:.92;}
  .kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px;}
  .kpi{background:#fff;border:1px solid #E4E0D5;border-radius:12px;padding:12px;text-align:center;}
  .kpi strong{display:block;font-size:22px;color:#0F6E6E;}
  .kpi span{font-size:12.5px;color:#52606D;}
  .box{background:#fff;border:1px solid #E4E0D5;border-radius:14px;padding:16px 18px;margin-bottom:16px;}
  .box h2{margin:0 0 12px;font-size:16.5px;border-bottom:1px solid #EFECE4;padding-bottom:8px;}
  table{width:100%;border-collapse:collapse;font-size:13.5px;}
  th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #EFECE4;vertical-align:top;}
  th{background:#FAF8F2;font-weight:600;}
  .sub{font-size:12px;color:#6E7C87;}
  .tag{display:inline-block;padding:2px 7px;border-radius:999px;font-size:11.5px;font-weight:600;margin:1px 2px;}
  .tag-ok{background:#E7F5EE;color:#257A52;}
  .tag-p0{background:#FDECEC;color:#C53030;}
  .tag-p1{background:#FCEEE9;color:#C85A32;}
  .tag-p2{background:#FEF5E6;color:#B87314;}
  .slot{border:1px solid #EAE6DC;border-radius:10px;padding:12px;margin-bottom:12px;break-inside:avoid;}
  .slot-bad{border-left:4px solid #C85A32;}
  .slot-head{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;}
  .note-block{margin:6px 0 8px;padding:7px 10px;background:#FAF8F2;border-radius:8px;font-size:13px;}
  .photo-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:8px;}
  figure{margin:0;border:1px solid #EAE6DC;border-radius:8px;overflow:hidden;background:#FAF8F2;}
  figure img{width:100%;height:190px;object-fit:cover;display:block;}
  figcaption{padding:5px 8px;font-size:12px;color:#52606D;}
  .ritual-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:6px;font-size:13px;}
  .r-item{padding:6px 9px;border-radius:7px;background:#FAF8F2;color:#52606D;}
  .r-item.ok{background:#E7F5EE;color:#257A52;font-weight:600;}
  .meta-note{margin:8px 0 0;font-size:12.5px;color:#52606D;}
  @media print{body{background:#fff;padding:0;}.box{box-shadow:none;}}
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <h1>${escapeHtml(label)}</h1>
    <p>导出范围：${escapeHtml(scopeText)} · 生成时间：${escapeHtml(formatTime(Date.now()))}</p>
    <p>提示：请将整个 ZIP 解压后再打开本文件，点击任意图片可看原图；按浏览器打印（Ctrl/Cmd + P）可存为 PDF 发给房修或家人。</p>
  </div>
  <div class="kpis">
    <div class="kpi"><strong>${totalPhotos}</strong><span>导出照片数</span></div>
    <div class="kpi"><strong>${totalSlots}</strong><span>覆盖点位数</span></div>
    <div class="kpi"><strong>${totalProblems}</strong><span>标错 / 备注项</span></div>
  </div>
  ${problemsHtml}
  ${measuresHtml}
  ${ritualHtml}
  ${stagesHtml}
</div>
</body>
</html>`;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function runZipExport({ targetStageIds = null, onlyIssues = false, labelPrefix = '验房全量包' }) {
  const scoped = collectExportScope(targetStageIds, onlyIssues);
  if (onlyIssues && scoped.length === 0) {
    showToast('目前还没有标记任何问题或备注');
    return;
  }

  const entries = [];
  entries.push({ name: '00_验房图文报告.html', data: buildHtmlReport(targetStageIds, onlyIssues) });
  entries.push({ name: '00_验房汇总报告.md', data: buildMarkdownReport(targetStageIds, onlyIssues) });

  const metaSnapshot = {
    projectLabel: state.settings.projectLabel,
    onlyIssues,
    exportedAt: new Date().toISOString(),
    acTimerElapsedMs: state.acTimerStart ? Date.now() - state.acTimerStart : 0,
    ritualDone: state.ritualDone,
    measurements: state.measurements,
    generalNote: state.generalNote,
    stages: scoped.map(({ stage, slots }) => ({
      id: stage.id,
      title: stage.title,
      slots: slots.map((slot) => {
        const st = getSlotState(slot.id);
        const photos = getSlotPhotos(slot.id);
        return {
          code: slot.code,
          title: slot.title,
          checked: st.checked || photos.length > 0,
          tags: st.tags || [],
          note: st.note || '',
          photos: photos.map((p, idx) => ({
            filename: buildPhotoFilename(stage, slot, st, p, idx),
            width: p.width,
            height: p.height,
            annotated: Boolean(p.annotated),
            caption: p.caption || '',
            createdAt: new Date(p.createdAt).toISOString()
          }))
        };
      })
    }))
  };
  entries.push({ name: '00_验房数据备份.json', data: JSON.stringify(metaSnapshot, null, 2) });

  for (const { stage, slots } of scoped) {
    for (const slot of slots) {
      const st = getSlotState(slot.id);
      const photos = getSlotPhotos(slot.id);
      photos.forEach((p, idx) => {
        entries.push({
          name: buildPhotoFilename(stage, slot, st, p, idx),
          data: p.blob,
          mtime: new Date(p.createdAt)
        });
      });
    }
  }

  const progressWrap = $('exportProgress');
  const progressText = $('exportProgressText');
  const progressBar = $('exportProgressBar');
  progressWrap.classList.remove('hidden');
  $('btnShareLastZip').classList.add('hidden');
  progressBar.style.width = '5%';
  progressText.textContent = `正在打包 ${entries.length} 个文件（含图文 HTML 报告）...`;

  try {
    const zipBlob = await buildZipBlob(entries, (done, total) => {
      const pct = Math.round((done / total) * 100);
      progressBar.style.width = `${pct}%`;
      progressText.textContent = `正在打包 (${done}/${total})...`;
    });

    const filename = `${sanitizeFileSegment(labelPrefix)}_${fileTimestamp()}.zip`;
    state.lastExportedZip = { blob: zipBlob, filename };
    triggerBlobDownload(zipBlob, filename);

    progressText.textContent = `打包完成：${filename}（${formatBytes(zipBlob.size)}，含图文 HTML 报告）`;
    const shareBtn = $('btnShareLastZip');
    try {
      const testFile = new File([zipBlob], filename, { type: 'application/zip' });
      if (navigator.canShare && navigator.canShare({ files: [testFile] })) {
        shareBtn.classList.remove('hidden');
      } else {
        shareBtn.classList.add('hidden');
      }
    } catch (_) {
      shareBtn.classList.add('hidden');
    }
    showToast(`已生成并开始下载（${formatBytes(zipBlob.size)}）`, 3200);
  } catch (err) {
    console.error('ZIP build failed:', err);
    progressText.textContent = '打包失败，可尝试按阶段分批导出以降低内存占用。';
    showToast('打包失败，请尝试按阶段分批导出', 3500);
  }
}

function renderExportModal() {
  const m = getGlobalMetrics();
  $('exportSummaryBox').innerHTML = `
    <div class="stat-tile"><strong>${m.photoCount}</strong><span>已拍照片</span></div>
    <div class="stat-tile"><strong>${m.doneCount}/${m.totalSlots}</strong><span>已完成点位</span></div>
    <div class="stat-tile"><strong>${m.defectSlotsCount}</strong><span>问题/备注项</span></div>
  `;

  const issueBtn = $('btnExportIssuesZip');
  issueBtn.disabled = m.defectSlotsCount === 0;
  issueBtn.textContent = m.defectSlotsCount > 0
    ? `🚩 仅导出已标错项 ZIP（${m.defectSlotsCount} 处点位 · ${m.defectPhotosCount} 张图）`
    : '🚩 仅导出已标错项 ZIP（当前无标错）';

  $('batchExportList').innerHTML = STAGES.map((stage) => {
    const sm = getStageMetrics(stage.id);
    const info = `${sm.photoCount} 张图 · ${sm.doneCount}/${sm.total} 已查${sm.issueCount ? ` · ${sm.issueCount} 处标错` : ''}`;
    return `
      <div class="batch-row">
        <div class="batch-row-info">
          <strong>${escapeHtml(stage.shortName)}</strong>
          <span>${info}</span>
        </div>
        <button class="btn btn-outline batch-btn" data-export-stage="${stage.id}" type="button" ${sm.photoCount === 0 && sm.doneCount === 0 ? 'disabled' : ''}>
          导出 ZIP
        </button>
      </div>
    `;
  }).join('');

  $('exportProgress').classList.add('hidden');
}

// --- Lightbox & Red-Circle / Arrow Annotation Engine ---

function syncAnnotateCanvasSize() {
  const img = $('lightboxImg');
  const canvas = $('annotateCanvas');
  const rect = img.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  redrawAnnotateCanvas();
}

function drawStrokeOnCtx(ctx, stroke, w, h, lineWidth) {
  const pts = stroke.points;
  if (!pts || pts.length < 2) return;

  const drawPath = () => {
    ctx.beginPath();
    if (stroke.tool === 'arrow') {
      const p0 = pts[0];
      const p1 = pts[pts.length - 1];
      const x0 = p0.x * w;
      const y0 = p0.y * h;
      const x1 = p1.x * w;
      const y1 = p1.y * h;
      const headLen = Math.max(lineWidth * 4.2, 16);
      const angle = Math.atan2(y1 - y0, x1 - x0);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - headLen * Math.cos(angle - Math.PI / 6), y1 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - headLen * Math.cos(angle + Math.PI / 6), y1 - headLen * Math.sin(angle + Math.PI / 6));
    } else {
      ctx.moveTo(pts[0].x * w, pts[0].y * h);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x * w, pts[i].y * h);
      }
    }
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // White contrast halo so red marks pop on both dark pipes and white walls
  drawPath();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = lineWidth + Math.max(3, lineWidth * 0.6);
  ctx.stroke();

  // Vivid crimson stroke
  drawPath();
  ctx.strokeStyle = '#E53935';
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function redrawAnnotateCanvas() {
  const canvas = $('annotateCanvas');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const lineWidth = Math.max(3.5, Math.min(canvas.width, canvas.height) * 0.011);
  for (const s of anno.strokes) {
    drawStrokeOnCtx(ctx, s, canvas.width, canvas.height, lineWidth);
  }
  if (anno.current) {
    drawStrokeOnCtx(ctx, anno.current, canvas.width, canvas.height, lineWidth);
  }
}

function setAnnotateMode(enabled) {
  anno.active = enabled;
  anno.strokes = [];
  anno.current = null;
  anno.drawing = false;

  $('annotateCanvas').classList.toggle('hidden', !enabled);
  $('annotateBar').classList.toggle('hidden', !enabled);
  $('lightboxBottom').classList.toggle('hidden', enabled);
  $('btnToggleAnnotate').classList.toggle('active', enabled);
  $('btnToggleAnnotate').textContent = enabled ? '标注中...' : '✏️ 红圈标注';

  if (enabled) {
    requestAnimationFrame(() => syncAnnotateCanvasSize());
  }
}

async function saveAnnotatedPhoto() {
  if (!anno.strokes.length) {
    showToast('请先在图片上用手指画圈或拉箭头');
    return;
  }
  const photo = state.photos.find((p) => p.id === state.lightboxPhotoId);
  if (!photo) return;

  showToast('正在保存红圈标注...', 4000);
  try {
    const img = await loadImageFromBlob(photo.blob);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);

    const lineWidth = Math.max(5, Math.round(Math.min(w, h) * 0.0085));
    for (const s of anno.strokes) {
      drawStrokeOnCtx(ctx, s, w, h, lineWidth);
    }

    const newBlob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('导出失败'))), 'image/jpeg', 0.9);
    });
    canvas.width = 0;
    canvas.height = 0;

    const mergedImg = await loadImageFromBlob(newBlob);
    const thumb = await resizeImageToBlob(mergedImg, 360, 0.76);

    photo.blob = newBlob;
    photo.thumbBlob = thumb.blob;
    photo.width = w;
    photo.height = h;
    photo.ext = 'jpg';
    photo.annotated = true;

    await updatePhoto(photo);
    revokeThumbUrl(photo.id);

    if (lightboxFullUrl) URL.revokeObjectURL(lightboxFullUrl);
    lightboxFullUrl = URL.createObjectURL(photo.blob);
    $('lightboxImg').src = lightboxFullUrl;
    $('lightboxMeta').textContent = `${formatTime(photo.createdAt)} · ${w}×${h} · ${formatBytes(photo.blob.size)} · 已标注`;

    setAnnotateMode(false);
    renderAll();
    showToast('已保存红圈标注到本地');
  } catch (err) {
    console.error('Save annotation failed:', err);
    showToast('保存标注失败，请重试', 3000);
  }
}

function openStaticLightbox(imgSrc, titleText) {
  state.lightboxPhotoId = null;
  setAnnotateMode(false);
  $('lightboxImg').src = imgSrc;
  $('lightboxMeta').textContent = titleText;
  $('btnToggleAnnotate').classList.add('hidden');
  $('lightboxBottom').classList.add('hidden');
  $('lightbox').classList.remove('hidden');
}

function openLightbox(photoId) {
  const photo = state.photos.find((p) => p.id === photoId);
  if (!photo) return;
  state.lightboxPhotoId = photoId;
  setAnnotateMode(false);
  $('btnToggleAnnotate').classList.remove('hidden');
  $('lightboxBottom').classList.remove('hidden');

  if (lightboxFullUrl) URL.revokeObjectURL(lightboxFullUrl);
  lightboxFullUrl = URL.createObjectURL(photo.blob);

  const img = $('lightboxImg');
  img.src = lightboxFullUrl;
  $('lightboxMeta').textContent = `${formatTime(photo.createdAt)} · ${photo.width || '?'}×${photo.height || '?'} · ${formatBytes(photo.blob?.size || 0)}${photo.annotated ? ' · 已标注' : ''}`;
  $('lightboxCaption').value = photo.caption || '';
  $('lightbox').classList.remove('hidden');
}

function closeLightbox() {
  setAnnotateMode(false);
  $('btnToggleAnnotate').classList.remove('hidden');
  $('lightboxBottom').classList.remove('hidden');
  $('lightbox').classList.add('hidden');
  state.lightboxPhotoId = null;
  if (lightboxFullUrl) {
    URL.revokeObjectURL(lightboxFullUrl);
    lightboxFullUrl = null;
  }
  $('lightboxImg').src = '';
}

// --- Modals ---

function openModal(id) {
  if (id === 'exportModal') renderExportModal();
  if (id === 'settingsModal') renderSettingsModal();
  if (id === 'sizesModal') renderGroupedMeasurementsInto('sizesModalGrid', 'modal');
  $(id).classList.remove('hidden');
}

function closeModal(id) {
  $(id).classList.add('hidden');
}

async function renderSettingsModal() {
  $('projectLabelInput').value = state.settings.projectLabel || '';
  $('qualitySelect').value = state.settings.quality || 'hd';
  const m = getGlobalMetrics();
  let quotaText = '';
  if (navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (est.quota) quotaText = `（浏览器可用配额约 ${formatBytes(est.quota)}）`;
    } catch (_) {}
  }
  $('storageInfoBox').textContent = `当前本机已存 ${m.photoCount} 张照片，占用约 ${formatBytes(m.totalBytes)}${quotaText}`;
}

// --- Event Wiring ---

function setupEvents() {
  // Stage tabs
  $('stageTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.stage-tab');
    if (!btn) return;
    state.currentStageId = btn.dataset.stage;
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Floorplan click
  $('floorplanSvg').addEventListener('click', (e) => {
    const zone = e.target.closest('.fp-zone');
    if (!zone) return;
    state.currentStageId = zone.dataset.stage;
    renderAll();
    $('stageBanner').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Map collapse & furniture toggle
  const toggleMap = () => {
    state.mapCollapsed = !state.mapCollapsed;
    $('floorplanSection').classList.toggle('collapsed', state.mapCollapsed);
    $('btnCollapseMap').textContent = state.mapCollapsed ? '展开' : '收起';
  };
  $('btnToggleMap').addEventListener('click', toggleMap);
  $('btnCollapseMap').addEventListener('click', toggleMap);

  $('btnToggleFurniture').addEventListener('click', () => {
    state.showFurniture = !state.showFurniture;
    $('btnToggleFurniture').textContent = state.showFurniture ? '家具:开' : '家具:关';
    renderFloorplanSvg();
  });

  // Map view mode switcher (SVG / Original / Compare)
  $('mapModeTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-map-mode]');
    if (!btn) return;
    const mode = btn.dataset.mapMode;
    $('mapViews').dataset.mode = mode;
    $('mapModeTabs').querySelectorAll('[data-map-mode]').forEach((b) => b.classList.toggle('active', b === btn));
    $('btnToggleFurniture').classList.toggle('hidden', mode === 'orig');
  });

  $('floorplanOrigImg').addEventListener('click', () => {
    openStaticLightbox('./floorplan-orig.jpg', '官方户型原图（已脱敏裁去签名与房号 · 总尺寸 7500/9200 × 15150）');
  });

  // Opening / Closing ritual tasks + AC Timer
  $('ritualSection').addEventListener('change', async (e) => {
    const cb = e.target.closest('[data-ritual-id]');
    if (!cb) return;
    const id = cb.dataset.ritualId;
    state.ritualDone[id] = cb.checked;
    await setKV('ritualDone', state.ritualDone);
    if (id === 'open_ac' && cb.checked && !state.acTimerStart) {
      state.acTimerStart = Date.now();
      await setKV('acTimerStart', state.acTimerStart);
      showToast('已同步启动空调制冷 30 分钟计时');
    }
    renderRitualSection();
    updateTimerUI();
  });

  $('ritualSection').addEventListener('click', async (e) => {
    if (e.target.closest('#btnStartTimer')) {
      state.acTimerStart = Date.now();
      state.ritualDone.open_ac = true;
      await Promise.all([
        setKV('acTimerStart', state.acTimerStart),
        setKV('ritualDone', state.ritualDone)
      ]);
      renderRitualSection();
      updateTimerUI();
      showToast('空调制冷计时已开始（满 30 分钟顶部会变绿提醒）');
      return;
    }
    if (e.target.closest('#btnStopTimer')) {
      state.acTimerStart = null;
      await setKV('acTimerStart', null);
      renderRitualSection();
      updateTimerUI();
      showToast('已停止计时');
    }
  });

  // Header timer pill jumps to Stage 6 closing check
  $('headerTimerBadge').addEventListener('click', () => {
    state.currentStageId = 's6';
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Filter chips
  $('filterBar').addEventListener('click', (e) => {
    const chip = e.target.closest('.filter-chip');
    if (!chip) return;
    state.filter = chip.dataset.filter;
    $('filterBar').querySelectorAll('.filter-chip').forEach((c) => c.classList.toggle('active', c === chip));
    renderSlotsList();
  });

  // Delegated slot card events
  const slotsList = $('slotsList');

  slotsList.addEventListener('change', async (e) => {
    const input = e.target.closest('input[type="file"]');
    if (!input) return;
    const { captureStage, captureSlot } = input.dataset;
    const files = input.files;
    await handleFilesForSlot(captureStage, captureSlot, files);
    input.value = '';
  });

  slotsList.addEventListener('click', async (e) => {
    const thumb = e.target.closest('.thumb-item');
    if (thumb) {
      openLightbox(thumb.dataset.photoId);
      return;
    }

    const doneBtn = e.target.closest('[data-toggle-done]');
    if (doneBtn) {
      const slotId = doneBtn.dataset.toggleDone;
      const cur = getSlotState(slotId);
      const next = { ...cur, slotId, checked: !cur.checked };
      state.slotStates[slotId] = next;
      await saveSlotState(next);
      renderAll();
      return;
    }

    const tagBtn = e.target.closest('.issue-tag');
    if (tagBtn) {
      const { slotId, tagId } = tagBtn.dataset;
      const cur = getSlotState(slotId);
      let tags = [...(cur.tags || [])];
      if (tags.includes(tagId)) {
        tags = tags.filter((t) => t !== tagId);
      } else if (tagId === 'ok') {
        tags = ['ok'];
      } else {
        tags = tags.filter((t) => t !== 'ok');
        tags.push(tagId);
      }
      const next = { ...cur, slotId, tags, checked: cur.checked || tags.length > 0 };
      state.slotStates[slotId] = next;
      await saveSlotState(next);
      renderAll();
      return;
    }

    const delCustomBtn = e.target.closest('[data-del-custom]');
    if (delCustomBtn) {
      const slotId = delCustomBtn.dataset.delCustom;
      if (!confirm('确认删除这个临时点位及其照片吗？')) return;
      await deleteCustomSlot(slotId);
      state.customSlots = state.customSlots.filter((c) => c.id !== slotId);
      state.photos.filter((p) => p.slotId === slotId).forEach((p) => revokeThumbUrl(p.id));
      state.photos = state.photos.filter((p) => p.slotId !== slotId);
      delete state.slotStates[slotId];
      renderAll();
      showToast('已删除临时点位');
    }
  });

  let noteTimer = null;
  slotsList.addEventListener('input', (e) => {
    const ta = e.target.closest('[data-note-slot]');
    if (!ta) return;
    const slotId = ta.dataset.noteSlot;
    const val = ta.value;
    const cur = getSlotState(slotId);
    const next = { ...cur, slotId, note: val };
    state.slotStates[slotId] = next;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => saveSlotState(next), 260);
  });

  let mTimer = null;
  const onMeasureInput = (e) => {
    const inp = e.target.closest('[data-measure-id]');
    if (!inp) return;
    const key = inp.dataset.measureId;
    const val = inp.value;
    state.measurements[key] = val;
    // Sync across Stage 6 inline inputs and Sizes modal inputs
    document.querySelectorAll(`[data-measure-id="${key}"]`).forEach((other) => {
      if (other !== inp) other.value = val;
    });
    clearTimeout(mTimer);
    mTimer = setTimeout(() => setKV('measurements', state.measurements), 260);
  };
  $('measurementsGrid').addEventListener('input', onMeasureInput);
  $('sizesModalGrid').addEventListener('input', onMeasureInput);

  const copySizesToClipboard = async () => {
    const txt = buildSizesQuoteText();
    try {
      await navigator.clipboard.writeText(txt);
      showToast('《全屋定制初报价尺寸表》已复制到剪贴板');
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('尺寸表已复制');
    }
  };
  $('btnCopySizesModal').addEventListener('click', copySizesToClipboard);
  $('btnCopySizesInline').addEventListener('click', copySizesToClipboard);

  let gNoteTimer = null;
  $('generalNoteInput').addEventListener('input', (e) => {
    state.generalNote = e.target.value;
    clearTimeout(gNoteTimer);
    gNoteTimer = setTimeout(() => setKV('generalNote', state.generalNote), 260);
  });

  // Stage pager
  $('btnPrevStage').addEventListener('click', () => {
    const idx = STAGES.findIndex((s) => s.id === state.currentStageId);
    if (idx > 0) {
      state.currentStageId = STAGES[idx - 1].id;
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  $('btnNextStage').addEventListener('click', () => {
    const idx = STAGES.findIndex((s) => s.id === state.currentStageId);
    if (idx < STAGES.length - 1) {
      state.currentStageId = STAGES[idx + 1].id;
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      openModal('exportModal');
    }
  });

  // Add custom slot
  $('btnAddCustomSlot').addEventListener('click', () => {
    $('customSlotName').value = '';
    $('customSlotTip').value = '';
    openModal('customSlotModal');
  });

  $('btnConfirmCustomSlot').addEventListener('click', async () => {
    const title = $('customSlotName').value.trim();
    if (!title) {
      showToast('请输入点位名称');
      return;
    }
    const tip = $('customSlotTip').value.trim();
    const stageId = state.currentStageId;
    const stage = STAGES.find((s) => s.id === stageId);
    const existingCount = state.customSlots.filter((c) => c.stageId === stageId).length;
    const slot = {
      id: `custom_${Date.now()}`,
      stageId,
      code: `${Number(stage.code)}-临${existingCount + 1}`,
      title,
      priority: 'must',
      tip,
      isCustom: true,
      createdAt: Date.now()
    };
    await saveCustomSlot(slot);
    state.customSlots.push(slot);
    closeModal('customSlotModal');
    renderAll();
    showToast('已添加临时点位');
  });

  // Modals open / close
  $('btnOpenExport').addEventListener('click', () => openModal('exportModal'));
  $('btnOpenSizes').addEventListener('click', () => openModal('sizesModal'));
  $('btnOpenGuide').addEventListener('click', () => openModal('guideModal'));
  $('btnOpenSettings').addEventListener('click', () => openModal('settingsModal'));

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  // Export actions
  $('btnExportAllZip').addEventListener('click', () => {
    if (state.photos.length === 0 && Object.keys(state.slotStates).length === 0) {
      showToast('还没有采集任何照片或记录');
      return;
    }
    runZipExport({
      targetStageIds: null,
      onlyIssues: false,
      labelPrefix: state.settings.projectLabel || '验房全量包'
    });
  });

  $('btnExportIssuesZip').addEventListener('click', () => {
    runZipExport({
      targetStageIds: null,
      onlyIssues: true,
      labelPrefix: `${state.settings.projectLabel || '验房'}_标错整改包`
    });
  });

  $('batchExportList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-export-stage]');
    if (!btn) return;
    const stageId = btn.dataset.exportStage;
    const stage = STAGES.find((s) => s.id === stageId);
    runZipExport({
      targetStageIds: [stageId],
      onlyIssues: false,
      labelPrefix: stage ? stage.folderName : stageId
    });
  });

  $('btnShareLastZip').addEventListener('click', async () => {
    if (!state.lastExportedZip) return;
    try {
      const file = new File([state.lastExportedZip.blob], state.lastExportedZip.filename, { type: 'application/zip' });
      await navigator.share({ title: '新房开放日验房数据包', files: [file] });
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        showToast('系统分享失败，请使用已下载的文件', 2600);
      }
    }
  });

  $('btnCopyReport').addEventListener('click', async () => {
    const md = buildMarkdownReport(null, false);
    try {
      await navigator.clipboard.writeText(md);
      showToast('文字版《现场问题快报》已复制到剪贴板');
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = md;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('文字版《现场问题快报》已复制');
    }
  });

  // Settings
  $('projectLabelInput').addEventListener('change', async (e) => {
    state.settings.projectLabel = e.target.value.trim() || '首次开放日验房记录';
    await setKV('settings', state.settings);
    showToast('标题已保存');
  });

  $('qualitySelect').addEventListener('change', async (e) => {
    state.settings.quality = e.target.value;
    await setKV('settings', state.settings);
    showToast('照片画质设置已更新（对后续拍照生效）');
  });

  $('btnClearAll').addEventListener('click', async () => {
    if (!confirm('确认要清空本机所有验房照片与记录吗？此操作无法撤销。')) return;
    if (!confirm('请再次确认：是否已导出并保存 ZIP 包？点“确定”立即清空。')) return;
    await clearAllData();
    for (const p of state.photos) revokeThumbUrl(p.id);
    state.photos = [];
    state.slotStates = {};
    state.customSlots = [];
    state.measurements = {};
    state.generalNote = '';
    state.ritualDone = {};
    state.acTimerStart = null;
    closeModal('settingsModal');
    renderAll();
    showToast('已清空所有本地数据');
  });

  // Lightbox & Annotation wiring
  $('btnCloseLightbox').addEventListener('click', closeLightbox);
  $('btnToggleAnnotate').addEventListener('click', () => {
    setAnnotateMode(!anno.active);
  });

  $('btnToolPen').addEventListener('click', () => {
    anno.tool = 'pen';
    $('btnToolPen').classList.add('active');
    $('btnToolArrow').classList.remove('active');
  });

  $('btnToolArrow').addEventListener('click', () => {
    anno.tool = 'arrow';
    $('btnToolArrow').classList.add('active');
    $('btnToolPen').classList.remove('active');
  });

  $('btnAnnoUndo').addEventListener('click', () => {
    anno.strokes.pop();
    redrawAnnotateCanvas();
  });

  $('btnAnnoClear').addEventListener('click', () => {
    anno.strokes = [];
    redrawAnnotateCanvas();
  });

  $('btnAnnoCancel').addEventListener('click', () => setAnnotateMode(false));
  $('btnAnnoSave').addEventListener('click', saveAnnotatedPhoto);

  const canvas = $('annotateCanvas');
  const getNormPoint = (ev) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height))
    };
  };

  canvas.addEventListener('pointerdown', (ev) => {
    if (!anno.active) return;
    ev.preventDefault();
    canvas.setPointerCapture(ev.pointerId);
    anno.drawing = true;
    const pt = getNormPoint(ev);
    anno.current = { tool: anno.tool, points: [pt, pt] };
    redrawAnnotateCanvas();
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (!anno.drawing || !anno.current) return;
    ev.preventDefault();
    const pt = getNormPoint(ev);
    if (anno.current.tool === 'arrow') {
      anno.current.points = [anno.current.points[0], pt];
    } else {
      anno.current.points.push(pt);
    }
    redrawAnnotateCanvas();
  });

  const finishStroke = () => {
    if (!anno.drawing || !anno.current) return;
    anno.drawing = false;
    anno.strokes.push(anno.current);
    anno.current = null;
    redrawAnnotateCanvas();
  };
  canvas.addEventListener('pointerup', finishStroke);
  canvas.addEventListener('pointercancel', finishStroke);

  window.addEventListener('resize', () => {
    if (anno.active) syncAnnotateCanvasSize();
  });

  let capTimer = null;
  $('lightboxCaption').addEventListener('input', (e) => {
    const photo = state.photos.find((p) => p.id === state.lightboxPhotoId);
    if (!photo) return;
    photo.caption = e.target.value;
    clearTimeout(capTimer);
    capTimer = setTimeout(async () => {
      await updatePhoto(photo);
      renderSlotsList();
    }, 300);
  });

  $('btnDownloadPhoto').addEventListener('click', () => {
    const photo = state.photos.find((p) => p.id === state.lightboxPhotoId);
    if (!photo) return;
    const slot = getStageSlots(photo.stageId).find((s) => s.id === photo.slotId);
    const idx = getSlotPhotos(photo.slotId).findIndex((p) => p.id === photo.id);
    const name = `${sanitizeFileSegment(slot?.code || 'photo')}_${sanitizeFileSegment(slot?.title || '现场照片')}_${idx + 1}.${photo.ext || 'jpg'}`;
    triggerBlobDownload(photo.blob, name);
    showToast('已开始保存原图');
  });

  $('btnDeletePhoto').addEventListener('click', async () => {
    const photoId = state.lightboxPhotoId;
    if (!photoId) return;
    if (!confirm('确认删除这张照片吗？')) return;
    await deletePhoto(photoId);
    revokeThumbUrl(photoId);
    state.photos = state.photos.filter((p) => p.id !== photoId);
    closeLightbox();
    renderAll();
    showToast('照片已删除');
  });

  // Network indicator
  const updateOnlineBadge = () => {
    const badge = $('offlineBadge');
    if (navigator.onLine) {
      badge.textContent = '本地离线可用';
      badge.classList.remove('is-offline');
    } else {
      badge.textContent = '离线模式运行中';
      badge.classList.add('is-offline');
    }
  };
  window.addEventListener('online', updateOnlineBadge);
  window.addEventListener('offline', updateOnlineBadge);
  updateOnlineBadge();
}

// --- Boot ---

async function init() {
  try {
    const [photos, slotStates, customSlots, measurements, generalNote, settings, ritualDone, acTimerStart] = await Promise.all([
      getAllPhotos(),
      getAllSlotStates(),
      getAllCustomSlots(),
      getKV('measurements', {}),
      getKV('generalNote', ''),
      getKV('settings', null),
      getKV('ritualDone', {}),
      getKV('acTimerStart', null)
    ]);
    state.photos = photos;
    state.slotStates = slotStates;
    state.customSlots = customSlots;
    state.measurements = measurements || {};
    state.generalNote = generalNote || '';
    if (settings) state.settings = { ...state.settings, ...settings };
    state.ritualDone = ritualDone || {};
    state.acTimerStart = acTimerStart || null;
  } catch (err) {
    console.error('Init DB error:', err);
    showToast('本地存储初始化受限，请避免使用无痕模式打开', 4000);
  }

  setupEvents();
  renderAll();

  clearInterval(timerInterval);
  timerInterval = setInterval(updateTimerUI, 1000);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
