import {
  STAGES,
  ISSUE_TAGS,
  DEFAULT_MEASUREMENTS,
  MEASUREMENT_GROUPS,
  FLOORPLAN_ZONES,
  REMODEL_FLOORPLAN_ZONES,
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
  mapMode: 'svg', // svg | remodel | orig | compare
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
  const fFill = 'rgba(255, 253, 248, 0.78)';
  const cabFill = 'rgba(232, 222, 204, 0.84)';

  return `
    <g class="fp-furniture" stroke="${fStroke}" stroke-width="0.9" fill="${fFill}">
      <!-- ===== 1. 上方次卧（120..222, 46..176；门在右下 184..216） ===== -->
      <!-- 北窗书桌 -->
      <rect x="132" y="50" width="66" height="14" rx="1.5" fill="${cabFill}"/>
      <text x="165" y="59.5" class="fp-furn-label">北窗书桌</text>
      <!-- 1.5m 床（靠左外墙） -->
      <rect x="124" y="98" width="56" height="44" rx="2"/>
      <rect x="126" y="102" width="11" height="16" rx="2"/>
      <rect x="126" y="122" width="11" height="16" rx="2"/>
      <line x1="144" y1="98" x2="144" y2="142" stroke-dasharray="2,2"/>
      <text x="161" y="122.5" class="fp-furn-label">1.5m床</text>
      <!-- 床头柜 -->
      <rect x="124" y="146" width="14" height="14" rx="1.5" fill="${cabFill}"/>
      <!-- 右侧满墙衣柜（避开右下门洞） -->
      <rect x="202" y="66" width="17" height="76" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <line x1="202" y1="91" x2="219" y2="91" stroke-width="0.6"/>
      <line x1="202" y1="117" x2="219" y2="117" stroke-width="0.6"/>
      <text x="210.5" y="106" class="fp-furn-label" transform="rotate(-90 210.5 106)">衣柜</text>

      <!-- ===== 2. 玄关（120..222, 176..224；强弱电箱凹位做薄款玄关柜） ===== -->
      <rect x="126" y="179" width="52" height="12" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="152" y="187.5" class="fp-furn-label">鞋柜/电箱</text>

      <!-- ===== 3. 厨房（222..330, 84..188；下口 y=188 为全宽推拉门） ===== -->
      <!-- L 型连体操作台 -->
      <path d="M 225 87 L 327 87 L 327 166 L 307 166 L 307 106 L 225 106 Z" fill="${cabFill}"/>
      <!-- 北窗下双槽水槽 -->
      <rect x="255" y="90" width="38" height="13" rx="2" fill="#FFFFFF"/>
      <line x1="274" y1="90" x2="274" y2="103" stroke-width="0.7"/>
      <circle cx="264" cy="96.5" r="1.4" fill="${fStroke}"/>
      <circle cx="284" cy="96.5" r="1.4" fill="${fStroke}"/>
      <!-- 右侧双头燃气灶（紧邻设备平台烟道） -->
      <rect x="309.5" y="114" width="15" height="36" rx="2" fill="#FFFFFF"/>
      <circle cx="317" cy="124" r="4.2" fill="none"/>
      <circle cx="317" cy="140" r="4.2" fill="none"/>
      <!-- 左侧双开门冰箱位 -->
      <rect x="226" y="112" width="28" height="28" rx="2" fill="${cabFill}"/>
      <line x1="226" y1="126" x2="254" y2="126" stroke-width="0.6"/>
      <text x="240" y="128.5" class="fp-furn-label">冰箱</text>

      <!-- ===== 4. 设备平台（330..390, 84..216；含烟道与外机） ===== -->
      <rect x="355" y="94" width="29" height="42" rx="2" fill="rgba(255,255,255,0.7)" stroke-dasharray="3,2"/>
      <circle cx="369.5" cy="115" r="9.5" fill="none" stroke-width="0.8"/>
      <text x="369.5" y="117.5" class="fp-furn-label">外机</text>

      <!-- ===== 5. 餐厅（公卫右墙完整无门 -> 整面餐边柜 + 6人餐桌） ===== -->
      <rect x="175" y="228" width="16" height="88" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="183" y="274" class="fp-furn-label" transform="rotate(-90 183 274)">餐边柜</text>
      <!-- 6 人长餐桌 -->
      <rect x="222" y="212" width="70" height="36" rx="3"/>
      <text x="257" y="232.5" class="fp-furn-label">6人餐桌</text>
      <rect x="230" y="205" width="14" height="5" rx="1.5"/>
      <rect x="250" y="205" width="14" height="5" rx="1.5"/>
      <rect x="270" y="205" width="14" height="5" rx="1.5"/>
      <rect x="230" y="250" width="14" height="5" rx="1.5"/>
      <rect x="250" y="250" width="14" height="5" rx="1.5"/>
      <rect x="270" y="250" width="14" height="5" rx="1.5"/>

      <!-- ===== 6. 客厅（沙发面朝下方实墙电视柜，左留过道直达三卧） ===== -->
      <path d="M 216 300 L 314 300 L 314 344 L 290 344 L 290 326 L 216 326 Z"/>
      <line x1="216" y1="306" x2="314" y2="306" stroke-width="0.7"/>
      <line x1="248" y1="306" x2="248" y2="326" stroke-width="0.6"/>
      <line x1="290" y1="306" x2="290" y2="326" stroke-width="0.6"/>
      <text x="253" y="319" class="fp-furn-label">四人位大沙发</text>
      <!-- 茶几 -->
      <rect x="232" y="338" width="46" height="20" rx="4"/>
      <text x="255" y="350.5" class="fp-furn-label">茶几</text>
      <!-- 下方实墙电视柜 + 电视 -->
      <rect x="224" y="378" width="96" height="14" rx="1.5" fill="${cabFill}"/>
      <line x1="244" y1="389" x2="300" y2="389" stroke="#1B232A" stroke-width="2"/>
      <text x="272" y="386.5" class="fp-furn-label">电视柜</text>

      <!-- ===== 7. 右侧长阳台（330..390, 216..396；下端双立管旁洗烘家政柜） ===== -->
      <circle cx="372" cy="230" r="7" fill="rgba(166, 214, 179, 0.5)"/>
      <rect x="346" y="242" width="28" height="18" rx="5"/>
      <!-- 顶装电动晾衣架 -->
      <rect x="346" y="298" width="28" height="38" rx="2" fill="none" stroke-dasharray="3,2" stroke-width="0.7"/>
      <line x1="354" y1="302" x2="354" y2="332" stroke-width="0.6"/>
      <line x1="366" y1="302" x2="366" y2="332" stroke-width="0.6"/>
      <text x="360" y="320" class="fp-furn-label">晾衣区</text>
      <!-- 下端双立管旁：洗烘一体 + 家政柜 -->
      <rect x="354" y="344" width="32" height="46" rx="1.5" fill="${cabFill}"/>
      <circle cx="370" cy="358" r="7.5" fill="#FFFFFF"/>
      <text x="370" y="379" class="fp-furn-label">洗烘/柜</text>

      <!-- ===== 8. 公卫（120..172, 224..324；门在顶部右侧 146..170） ===== -->
      <!-- 左上浴室柜 -->
      <rect x="123" y="227" width="21" height="26" rx="1.5" fill="${cabFill}"/>
      <ellipse cx="133.5" cy="240" rx="5.5" ry="8" fill="#FFFFFF"/>
      <!-- 中左靠窗马桶 -->
      <rect x="123" y="260" width="7" height="14" rx="1"/>
      <ellipse cx="136" cy="267" rx="6.5" ry="5.5"/>
      <!-- 底部干湿分离淋浴区（避开左下管道井） -->
      <rect x="136" y="286" width="33" height="35" fill="rgba(230,243,242,0.5)" stroke-dasharray="2,2"/>
      <line x1="140" y1="290" x2="165" y2="317" stroke-width="0.5" opacity="0.5"/>
      <line x1="165" y1="290" x2="140" y2="317" stroke-width="0.5" opacity="0.5"/>

      <!-- ===== 9. 主卫（58..160, 324..392；门在底部中偏左 92..118） ===== -->
      <!-- 左侧靠窗独立淋浴房 -->
      <rect x="61" y="327" width="29" height="62" fill="rgba(230,243,242,0.5)" stroke-dasharray="2,2"/>
      <line x1="65" y1="331" x2="86" y2="385" stroke-width="0.5" opacity="0.5"/>
      <line x1="86" y1="331" x2="65" y2="385" stroke-width="0.5" opacity="0.5"/>
      <!-- 顶中智能马桶 -->
      <rect x="99" y="327" width="16" height="7" rx="1"/>
      <ellipse cx="107" cy="341" rx="6.5" ry="8"/>
      <!-- 右侧长浴室柜 -->
      <rect x="126" y="327" width="31" height="58" rx="1.5" fill="${cabFill}"/>
      <ellipse cx="141.5" cy="356" rx="7" ry="12" fill="#FFFFFF"/>

      <!-- ===== 10. 主卧（58..186, 392..592；门在右上过道 186, 396..432） ===== -->
      <rect x="62" y="440" width="14" height="14" rx="1.5" fill="${cabFill}"/>
      <rect x="62" y="528" width="14" height="14" rx="1.5" fill="${cabFill}"/>
      <!-- 1.8m 双人床 -->
      <rect x="62" y="457" width="74" height="68" rx="2.5"/>
      <rect x="65" y="463" width="13" height="23" rx="2"/>
      <rect x="65" y="494" width="13" height="23" rx="2"/>
      <line x1="87" y1="457" x2="87" y2="525" stroke-dasharray="2.5,2"/>
      <text x="108" y="494" class="fp-furn-label">1.8m大床</text>
      <!-- 右侧满墙大衣柜（完全避开右上主卧门） -->
      <rect x="166" y="440" width="18" height="114" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <line x1="166" y1="469" x2="184" y2="469" stroke-width="0.6"/>
      <line x1="166" y1="498" x2="184" y2="498" stroke-width="0.6"/>
      <line x1="166" y1="526" x2="184" y2="526" stroke-width="0.6"/>
      <text x="175" y="499" class="fp-furn-label" transform="rotate(-90 175 499)">满墙大衣柜</text>
      <!-- 靠飘窗梳妆台 -->
      <rect x="130" y="538" width="32" height="15" rx="1.5" fill="${cabFill}"/>
      <text x="146" y="548" class="fp-furn-label">梳妆台</text>

      <!-- ===== 11. 下中次卧（186..278, 436..592；门在顶部右侧 242..274） ===== -->
      <rect x="189" y="439" width="48" height="15" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="213" y="449" class="fp-furn-label">衣柜</text>
      <rect x="189" y="462" width="14" height="14" rx="1.5" fill="${cabFill}"/>
      <!-- 1.5m 床 -->
      <rect x="189" y="480" width="54" height="64" rx="2"/>
      <rect x="192" y="484" width="12" height="22" rx="2"/>
      <rect x="192" y="514" width="12" height="22" rx="2"/>
      <line x1="210" y1="480" x2="210" y2="544" stroke-dasharray="2,2"/>
      <text x="226" y="515" class="fp-furn-label">1.5m床</text>
      <!-- 右侧靠飘窗书桌 -->
      <rect x="258" y="508" width="17" height="44" rx="1.5" fill="${cabFill}"/>
      <text x="266.5" y="532" class="fp-furn-label" transform="rotate(-90 266.5 532)">书桌</text>

      <!-- ===== 12. 右下次卧 + 小阳台（278..390, 396..592；门在左上 278, 404..434） ===== -->
      <!-- 左墙衣柜（完全避开左上门洞） -->
      <rect x="281" y="442" width="17" height="84" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="289.5" y="486" class="fp-furn-label" transform="rotate(-90 289.5 486)">衣柜</text>
      <!-- 头朝上 1.5m 床 -->
      <rect x="312" y="400" width="52" height="64" rx="2"/>
      <rect x="317" y="403" width="19" height="12" rx="2"/>
      <rect x="340" y="403" width="19" height="12" rx="2"/>
      <line x1="312" y1="423" x2="364" y2="423" stroke-dasharray="2,2"/>
      <text x="338" y="445" class="fp-furn-label">1.5m床</text>
      <!-- 床头柜 & 右窗书桌 -->
      <rect x="368" y="400" width="18" height="15" rx="1.5" fill="${cabFill}"/>
      <rect x="368" y="470" width="18" height="44" rx="1.5" fill="${cabFill}"/>
      <text x="377" y="494" class="fp-furn-label" transform="rotate(-90 377 494)">书桌</text>
      <!-- 独立小阳台花架/矮柜 + 绿植 -->
      <rect x="283" y="556" width="38" height="26" rx="2" fill="${cabFill}"/>
      <text x="302" y="571.5" class="fp-furn-label">花架/矮柜</text>
      <circle cx="364" cy="570" r="9" fill="rgba(166, 214, 179, 0.48)"/>
    </g>
  `;
}

function buildRemodelFurnitureSvg() {
  const fStroke = '#7C6D58';
  const fFill = 'rgba(255, 253, 248, 0.82)';
  const cabFill = 'rgba(232, 222, 204, 0.86)';

  return `
    <g class="fp-furniture" stroke="${fStroke}" stroke-width="0.9" fill="${fFill}">
      <!-- ===== 上半区（1–5、7–8）：与原格局完全保持一致 ===== -->
      <!-- 1. 上方次卧 -->
      <rect x="132" y="50" width="66" height="14" rx="1.5" fill="${cabFill}"/>
      <text x="165" y="59.5" class="fp-furn-label">北窗书桌</text>
      <rect x="124" y="98" width="56" height="44" rx="2"/>
      <rect x="126" y="102" width="11" height="16" rx="2"/>
      <rect x="126" y="122" width="11" height="16" rx="2"/>
      <line x1="144" y1="98" x2="144" y2="142" stroke-dasharray="2,2"/>
      <text x="161" y="122.5" class="fp-furn-label">1.5m床</text>
      <rect x="124" y="146" width="14" height="14" rx="1.5" fill="${cabFill}"/>
      <rect x="202" y="66" width="17" height="76" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="210.5" y="106" class="fp-furn-label" transform="rotate(-90 210.5 106)">衣柜</text>

      <!-- 2. 玄关 -->
      <rect x="126" y="179" width="52" height="12" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="152" y="187.5" class="fp-furn-label">鞋柜/电箱</text>

      <!-- 3. 厨房 -->
      <path d="M 225 87 L 327 87 L 327 166 L 307 166 L 307 106 L 225 106 Z" fill="${cabFill}"/>
      <rect x="255" y="90" width="38" height="13" rx="2" fill="#FFFFFF"/>
      <line x1="274" y1="90" x2="274" y2="103" stroke-width="0.7"/>
      <rect x="309.5" y="114" width="15" height="36" rx="2" fill="#FFFFFF"/>
      <circle cx="317" cy="124" r="4.2" fill="none"/>
      <circle cx="317" cy="140" r="4.2" fill="none"/>
      <rect x="226" y="112" width="28" height="28" rx="2" fill="${cabFill}"/>
      <text x="240" y="128.5" class="fp-furn-label">冰箱</text>

      <!-- 4. 设备平台 -->
      <rect x="355" y="94" width="29" height="42" rx="2" fill="rgba(255,255,255,0.7)" stroke-dasharray="3,2"/>
      <circle cx="369.5" cy="115" r="9.5" fill="none" stroke-width="0.8"/>
      <text x="369.5" y="117.5" class="fp-furn-label">外机</text>

      <!-- 5. 餐厅 -->
      <rect x="175" y="228" width="16" height="88" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="183" y="274" class="fp-furn-label" transform="rotate(-90 183 274)">餐边柜</text>
      <rect x="222" y="212" width="70" height="36" rx="3"/>
      <text x="257" y="232.5" class="fp-furn-label">6人餐桌</text>
      <rect x="230" y="205" width="14" height="5" rx="1.5"/>
      <rect x="250" y="205" width="14" height="5" rx="1.5"/>
      <rect x="270" y="205" width="14" height="5" rx="1.5"/>
      <rect x="230" y="250" width="14" height="5" rx="1.5"/>
      <rect x="250" y="250" width="14" height="5" rx="1.5"/>
      <rect x="270" y="250" width="14" height="5" rx="1.5"/>

      <!-- 6. 改造客厅：4.35m 对称双隐形门护墙板大电视墙（85寸居中不偏心！） -->
      <path d="M 204 298 L 306 298 L 306 340 L 282 340 L 282 324 L 204 324 Z"/>
      <line x1="204" y1="304" x2="306" y2="304" stroke-width="0.7"/>
      <text x="246" y="317" class="fp-furn-label">居中四人位沙发</text>
      <rect x="226" y="336" width="46" height="19" rx="4"/>
      <text x="249" y="348" class="fp-furn-label">茶几</text>
      <rect x="212" y="378" width="82" height="14" rx="1.5" fill="${cabFill}"/>
      <line x1="222" y1="389" x2="284" y2="389" stroke="#1B232A" stroke-width="2.2"/>
      <text x="253" y="386.5" class="fp-furn-label">85"居中电视</text>

      <!-- 7. 右侧长阳台 -->
      <circle cx="372" cy="230" r="7" fill="rgba(166, 214, 179, 0.5)"/>
      <rect x="346" y="242" width="28" height="18" rx="5"/>
      <rect x="346" y="298" width="28" height="38" rx="2" fill="none" stroke-dasharray="3,2" stroke-width="0.7"/>
      <text x="360" y="320" class="fp-furn-label">晾衣区</text>
      <rect x="354" y="344" width="32" height="46" rx="1.5" fill="${cabFill}"/>
      <circle cx="370" cy="358" r="7.5" fill="#FFFFFF"/>
      <text x="370" y="379" class="fp-furn-label">洗烘/柜</text>

      <!-- 8. 公卫 -->
      <rect x="123" y="227" width="21" height="26" rx="1.5" fill="${cabFill}"/>
      <ellipse cx="133.5" cy="240" rx="5.5" ry="8" fill="#FFFFFF"/>
      <rect x="123" y="260" width="7" height="14" rx="1"/>
      <ellipse cx="136" cy="267" rx="6.5" ry="5.5"/>
      <rect x="136" y="286" width="33" height="35" fill="rgba(230,243,242,0.5)" stroke-dasharray="2,2"/>

      <!-- ===== 9. 改造主卫（门右移避床，北墙台盆 + 右角马桶 + 左淋浴） ===== -->
      <rect x="61" y="327" width="29" height="62" fill="rgba(230,243,242,0.5)" stroke-dasharray="2,2"/>
      <rect x="96" y="327" width="36" height="16" rx="1.5" fill="${cabFill}"/>
      <ellipse cx="114" cy="335" rx="9" ry="5" fill="#FFFFFF"/>
      <rect x="139" y="327" width="16" height="7" rx="1"/>
      <ellipse cx="147" cy="341" rx="6.5" ry="7.5"/>

      <!-- ===== 10. 改造大主卧（无隔断方正开阔 + 靠主卫墙 2.0m 衣柜 + 极简猫咪飘窗） ===== -->
      <!-- 靠主卫墙 2.0m 通顶衣柜（与右移主卫隐形门拉通平齐） -->
      <rect x="61" y="395" width="70" height="19" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <line x1="84" y1="395" x2="84" y2="414" stroke-width="0.6"/>
      <line x1="108" y1="395" x2="108" y2="414" stroke-width="0.6"/>
      <text x="96" y="407" class="fp-furn-label">2.0m衣柜</text>
      <!-- 2.0m 奶油法式大床 + 对称床头柜 -->
      <rect x="62" y="451" width="14" height="13" rx="1.5" fill="${cabFill}"/>
      <rect x="62" y="537" width="14" height="13" rx="1.5" fill="${cabFill}"/>
      <rect x="62" y="467" width="75" height="67" rx="2.5"/>
      <rect x="65" y="473" width="13" height="23" rx="2"/>
      <rect x="65" y="504" width="13" height="23" rx="2"/>
      <line x1="88" y1="467" x2="88" y2="534" stroke-dasharray="2.5,2"/>
      <text x="109" y="503" class="fp-furn-label">2.0m大床</text>
      <!-- 主卧极简阳光猫咪飘窗（无猫爬架！） -->
      <rect x="86" y="561" width="66" height="26" rx="3" fill="rgba(223,203,178,0.85)"/>
      <ellipse cx="99" cy="574" rx="9" ry="8" fill="#FFFDF8" stroke="#9E7E5B"/>
      <text x="129" y="576.5" class="fp-furn-label">猫咪阳光榻</text>
      <rect x="155" y="561" width="19" height="26" rx="2" fill="#F7F5EF" stroke="#B5ADA0"/>

      <!-- ===== 11. 改造 12㎡ 超级衣帽间（隔墙左移至 x=177，净宽约 2.75m） ===== -->
      <!-- 北墙：蒸汽衣物护理机 + 鞋包玄关柜 -->
      <rect x="218" y="399" width="18" height="17" rx="1" fill="rgba(213,229,228,0.9)" stroke="#0F6E6E"/>
      <text x="227" y="409.5" class="fp-furn-label" fill="#0F6E6E">护理</text>
      <rect x="238" y="399" width="37" height="16" rx="1" fill="${cabFill}" stroke-dasharray="2.5,1.5"/>
      <text x="256.5" y="409.5" class="fp-furn-label">鞋包柜</text>
      <!-- 东墙：4.6m 完整灯光玻璃主衣柜（一厘米未切！） -->
      <rect x="256" y="417" width="19" height="138" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <line x1="256" y1="452" x2="275" y2="452" stroke-width="0.6"/>
      <line x1="256" y1="486" x2="275" y2="486" stroke-width="0.6"/>
      <line x1="256" y1="520" x2="275" y2="520" stroke-width="0.6"/>
      <text x="265.5" y="486" class="fp-furn-label" transform="rotate(-90 265.5 486)">4.6m完整主柜</text>
      <!-- 中间正对 1.5m 双开门：1.4m × 60cm 竖向电竞/办公桌 + 工学椅（前后各 ~80cm 宽道！） -->
      <rect x="205" y="464" width="22" height="52" rx="3.5" fill="#EDE4D5" stroke="#5C4D3C" stroke-width="1"/>
      <line x1="211" y1="474" x2="211" y2="506" stroke="#1B232A" stroke-width="2" stroke-linecap="round"/>
      <text x="217" y="492" class="fp-furn-label" transform="rotate(-90 217 492)">1.4m电竞桌</text>
      <!-- 人体工学椅（背靠完整东衣柜、面朝西双开门） -->
      <rect x="231" y="482" width="14" height="16" rx="4" fill="#3B4956" stroke="#1B232A" stroke-width="0.85"/>
      <path d="M 244 481 Q 250 490 244 499" fill="none" stroke="#1B232A" stroke-width="1.4"/>
      <!-- 西南角：飘窗落地圆弧抽屉柜 + 拱形立柜 + 西墙 L 型梳妆台 -->
      <rect x="191" y="560" width="58" height="23" rx="4" fill="#FFFDF8" stroke="#8C7A68"/>
      <text x="220" y="574" class="fp-furn-label">落地抽屉柜</text>
      <rect x="252" y="560" width="23" height="24" rx="2" fill="rgba(223,203,178,0.85)"/>
      <text x="263.5" y="574.5" class="fp-furn-label">坐台</text>
      <rect x="179" y="560" width="11" height="14" rx="1.5" fill="rgba(218,186,138,0.65)" stroke="#9C7A4C"/>
      <rect x="179" y="528" width="16" height="31" rx="3" fill="#FFFDF8" stroke="#8C7A68"/>
      <circle cx="204" cy="544" r="5.5" fill="#E8D8C3"/>
      <text x="224" y="546.5" class="fp-furn-label">L型梳妆</text>

      <!-- ===== 12. 改造右下次卧（右上隐形门内开，床靠新建左墙朝右窗） ===== -->
      <rect x="334" y="400" width="52" height="18" rx="1" fill="${cabFill}" stroke-dasharray="3,1.5"/>
      <text x="360" y="411.5" class="fp-furn-label">衣柜</text>
      <rect x="282" y="454" width="64" height="52" rx="2"/>
      <rect x="285" y="459" width="12" height="19" rx="2"/>
      <rect x="285" y="482" width="12" height="19" rx="2"/>
      <line x1="305" y1="454" x2="305" y2="506" stroke-dasharray="2,2"/>
      <text x="322" y="483" class="fp-furn-label">1.5m床</text>
      <rect x="282" y="510" width="15" height="15" rx="1.5" fill="${cabFill}"/>
      <rect x="368" y="454" width="18" height="48" rx="1.5" fill="${cabFill}"/>
      <text x="377" y="480" class="fp-furn-label" transform="rotate(-90 377 480)">书桌</text>
      <rect x="283" y="556" width="38" height="26" rx="2" fill="${cabFill}"/>
      <text x="302" y="571.5" class="fp-furn-label">花架/矮柜</text>
      <circle cx="364" cy="570" r="9" fill="rgba(166, 214, 179, 0.48)"/>
    </g>
  `;
}

function renderFloorplanSvg() {
  const svg = $('floorplanSvg');
  const isRemodel = state.mapMode === 'remodel' || state.mapMode === 'compare';
  const zones = isRemodel ? REMODEL_FLOORPLAN_ZONES : FLOORPLAN_ZONES;

  // 1. 无缝房间底色层（零白隙）
  const zonesFillSvg = zones.map((z) => {
    const isActive = z.stageId === state.currentStageId;
    const fill = getZoneFill(z.stageId);
    return `
      <path
        class="fp-zone"
        data-stage="${z.stageId}"
        d="${z.path}"
        fill="${fill}"
        stroke="${isActive ? '#0F6E6E' : 'none'}"
        stroke-width="${isActive ? 2.2 : 0}"
        stroke-linejoin="miter"
      />
    `;
  }).join('');

  // 2. 房间名称与照片数标签
  const labelsSvg = zones.map((z) => {
    const lines = z.label.split('\n');
    const cx = z.labelX;
    const cy = z.labelY;
    const m = getStageMetrics(z.stageId);
    const labelTspans = lines
      .map((line, i) => `<tspan x="${cx}" dy="${i === 0 ? 0 : 13}">${escapeHtml(line)}</tspan>`)
      .join('');
    const halo = 'paint-order="stroke" stroke="rgba(255,255,255,0.9)" stroke-width="3.2" stroke-linejoin="round"';
    return `
      <g style="pointer-events:none;">
        <text x="${cx}" y="${cy}" class="fp-label" ${halo}>${labelTspans}</text>
        ${z.showCount ? `<text x="${cx}" y="${cy + lines.length * 13 + 1}" class="fp-sub" ${halo}>${m.photoCount}图</text>` : ''}
      </g>
    `;
  }).join('');

  const lowerWallsAndDoorsSvg = isRemodel
    ? `
      <!-- 改造后保留的非承重墙（下半区） -->
      <g stroke="#424D57" stroke-width="2.4" fill="none" stroke-linecap="square">
        <path d="M 58 392 H 92 M 118 392 H 133"/>
        <path d="M 218 396 H 296 M 326 396 H 330"/>
        <line x1="278" y1="436" x2="278" y2="532"/>
      </g>
      <!-- 拆除标线（红虚线）：原中下次卧顶墙 + 原隔墙旧位(左移25cm) + 右下次卧新门洞 -->
      <g stroke="#DC2626" stroke-width="1.7" stroke-dasharray="3,2.5" fill="none">
        <line x1="186" y1="436" x2="242" y2="436"/>
        <line x1="186" y1="436" x2="186" y2="556"/>
        <line x1="296" y1="396" x2="326" y2="396"/>
      </g>
      <!-- 新建/封堵墙（蓝实线）：封主卫旧门 + 拉平左过道 + 左移25cm新隔墙 + 封右下次卧旧门 -->
      <g stroke="#2563EB" stroke-width="2.8" fill="none" stroke-linecap="square">
        <line x1="92" y1="392" x2="118" y2="392"/>
        <path d="M 168 396 H 179 M 209 396 H 218"/>
        <line x1="177" y1="396" x2="177" y2="466"/>
        <line x1="177" y1="518" x2="177" y2="558"/>
        <line x1="278" y1="396" x2="278" y2="436"/>
      </g>
      <!-- 改造后的 4 处新门（翠绿）：右移主卫隐形门 + 4.35m左右双隐形门 + 1.5m双开吊轨移门 -->
      <g stroke="#059669" fill="none">
        <!-- 主卫右移隐形门（避床！） -->
        <line x1="157" y1="392" x2="157" y2="369" stroke-width="1.6"/>
        <path d="M 134 392 A 23 23 0 0 1 157 369" stroke-width="1" stroke-dasharray="2.5,2"/>
        <!-- 客厅左隐形门（进衣帽间总门） -->
        <line x1="179" y1="396" x2="179" y2="424" stroke-width="1.7"/>
        <path d="M 207 396 A 28 28 0 0 1 179 424" stroke-width="1" stroke-dasharray="2.5,2"/>
        <text x="193" y="388" class="fp-furn-label" fill="#059669" paint-order="stroke" stroke="#FCFBF8" stroke-width="2.4">左隐形门</text>
        <!-- 客厅右隐形门（进右下次卧） -->
        <line x1="326" y1="396" x2="326" y2="424" stroke-width="1.7"/>
        <path d="M 298 396 A 28 28 0 0 0 326 424" stroke-width="1" stroke-dasharray="2.5,2"/>
        <text x="311" y="388" class="fp-furn-label" fill="#059669" paint-order="stroke" stroke="#FCFBF8" stroke-width="2.4">右隐形门</text>
        <!-- 1.5m 长虹玻璃双开吊轨移门（轨道做在主卧侧） -->
        <line x1="174.5" y1="450" x2="174.5" y2="534" stroke-width="1" opacity="0.6"/>
        <rect x="172.5" y="466" width="3.5" height="24" rx="1" fill="#059669"/>
        <rect x="172.5" y="494" width="3.5" height="24" rx="1" fill="#059669"/>
      </g>
    `
    : `
      <!-- 原户型下半区非承重隔墙与门洞 -->
      <g stroke="#424D57" stroke-width="2.4" fill="none" stroke-linecap="square">
        <path d="M 58 392 H 92 M 118 392 H 168 V 398"/>
        <path d="M 218 396 H 330 M 278 396 V 404"/>
        <path d="M 186 436 V 592 M 186 436 H 242 M 274 436 H 278 V 532"/>
      </g>
      <g stroke="#0F6E6E" fill="none">
        <!-- 主卫原门 -->
        <line x1="118" y1="392" x2="118" y2="366" stroke-width="1.4"/>
        <path d="M 92 392 A 26 26 0 0 1 118 366" stroke-width="1" stroke-dasharray="2.5,2"/>
        <!-- 主卧原门 -->
        <line x1="186" y1="430" x2="156" y2="430" stroke-width="1.4"/>
        <path d="M 186 400 A 30 30 0 0 0 156 430" stroke-width="1" stroke-dasharray="2.5,2"/>
        <!-- 下中次卧原门 -->
        <line x1="274" y1="436" x2="274" y2="466" stroke-width="1.4"/>
        <path d="M 244 436 A 30 30 0 0 0 274 466" stroke-width="1" stroke-dasharray="2.5,2"/>
        <!-- 右下次卧原门 -->
        <line x1="278" y1="404" x2="306" y2="404" stroke-width="1.4"/>
        <path d="M 278 432 A 28 28 0 0 0 306 404" stroke-width="1" stroke-dasharray="2.5,2"/>
      </g>
    `;

  svg.innerHTML = `
    <rect x="0" y="0" width="460" height="640" rx="12" fill="#FCFBF8" />

    <!-- 四边工程总尺寸标注线（严格对应原图 7500 / 9200 / 15150） -->
    <g stroke="#52606D" stroke-width="0.95" fill="none" style="pointer-events:none;">
      <line x1="120" y1="18" x2="120" y2="42" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="390" y1="18" x2="390" y2="80" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="116" y1="24" x2="394" y2="24"/>
      <line x1="116" y1="28" x2="124" y2="20" stroke-width="1.3"/>
      <line x1="386" y1="28" x2="394" y2="20" stroke-width="1.3"/>
      <text x="255" y="16" class="fp-dim-text">7500 mm（上宽 7.50m）</text>

      <line x1="58" y1="596" x2="58" y2="622" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="390" y1="596" x2="390" y2="622" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="54" y1="614" x2="394" y2="614"/>
      <line x1="54" y1="618" x2="62" y2="610" stroke-width="1.3"/>
      <line x1="386" y1="618" x2="394" y2="610" stroke-width="1.3"/>
      <text x="224" y="631" class="fp-dim-text">9200 mm（下宽 9.20m · 双飘窗 + 独立小阳台）</text>

      <line x1="20" y1="46" x2="115" y2="46" stroke-dasharray="2,2" opacity="0.55"/>
      <line x1="20" y1="592" x2="54" y2="592" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="26" y1="42" x2="26" y2="596"/>
      <line x1="22" y1="50" x2="30" y2="42" stroke-width="1.3"/>
      <line x1="22" y1="596" x2="30" y2="588" stroke-width="1.3"/>
      <text x="17" y="319" class="fp-dim-text" transform="rotate(-90 17 319)">15150 mm（总进深 15.15m）</text>

      <line x1="394" y1="46" x2="434" y2="46" stroke-dasharray="2,2" opacity="0.55"/>
      <line x1="394" y1="592" x2="434" y2="592" stroke-dasharray="2,2" opacity="0.7"/>
      <line x1="426" y1="42" x2="426" y2="596"/>
      <line x1="422" y1="50" x2="430" y2="42" stroke-width="1.3"/>
      <line x1="422" y1="596" x2="430" y2="588" stroke-width="1.3"/>
      <text x="438" y="319" class="fp-dim-text" transform="rotate(90 438 319)">15150 mm（15.15m）</text>
    </g>

    <!-- 1. 无缝房间点击底色层 -->
    ${zonesFillSvg}

    <!-- 2. 精细家具与柜体参考层（原格局 vs 改造定稿） -->
    ${state.showFurniture ? (isRemodel ? buildRemodelFurnitureSvg() : buildFurnitureSvg()) : ''}

    <!-- 3. 真实墙体、门洞、外窗、立管与剪力墙 -->
    <g style="pointer-events:none;">
      <!-- 上半区与外围不变隔墙 -->
      <g stroke="#424D57" stroke-width="2.4" fill="none" stroke-linecap="square">
        <path d="M 120 176 H 184 V 184 M 216 184 H 222"/>
        <path d="M 222 84 V 188 H 228"/>
        <path d="M 222 84 H 244 M 304 84 H 390 M 330 216 H 390"/>
        <path d="M 120 220 V 256 M 120 292 V 324 M 58 324 H 70 M 106 324 H 160 M 58 324 V 502"/>
        <path d="M 120 224 H 146 M 172 224 V 324"/>
        <path d="M 84 558 H 278 M 84 558 V 592 H 390 V 532"/>
        <path d="M 390 216 V 396"/>
      </g>

      <!-- 下半区差异墙体与门洞（原格局 vs 改造定稿） -->
      ${lowerWallsAndDoorsSvg}

      <!-- 主要承重黑剪力墙（绝对不动，严格复刻原图） -->
      <g stroke="#1B232A" stroke-width="5" fill="none" stroke-linecap="square">
        <path d="M 120 176 V 46 H 142 M 198 46 H 222 V 84"/>
        <path d="M 308 84 H 330 V 154"/>
        <path d="M 172 324 H 160 V 392"/>
        <path d="M 330 376 V 396 H 390 V 422"/>
        <path d="M 390 488 V 532 H 372 M 278 564 V 532 H 298"/>
        <path d="M 58 502 V 558 H 84"/>
      </g>

      <!-- 外窗玻璃双线 -->
      <g stroke="#0F6E6E" stroke-width="2.6" opacity="0.72">
        <line x1="144" y1="46" x2="196" y2="46"/>
        <line x1="244" y1="84" x2="306" y2="84"/>
        <line x1="120" y1="256" x2="120" y2="292"/>
        <line x1="70" y1="324" x2="106" y2="324"/>
        <line x1="390" y1="424" x2="390" y2="486"/>
        <line x1="84" y1="592" x2="278" y2="592"/>
        <line x1="298" y1="592" x2="390" y2="592"/>
        <line x1="390" y1="218" x2="390" y2="394"/>
      </g>
      <line x1="390" y1="90" x2="390" y2="212" stroke="#52606D" stroke-width="2.4" stroke-dasharray="3,2"/>

      <!-- 上半区与阳台门洞（不变） -->
      <g stroke="#0F6E6E" fill="none">
        <line x1="120" y1="218" x2="86" y2="218" stroke-width="1.8"/>
        <path d="M 86 218 A 34 34 0 0 1 120 184" stroke-width="1.3" stroke-dasharray="3,2"/>
        <text x="72" y="204" class="fp-sub" fill="#0F6E6E" font-weight="700">入户门</text>

        <line x1="216" y1="176" x2="216" y2="146" stroke-width="1.4"/>
        <path d="M 186 176 A 30 30 0 0 1 216 146" stroke-width="1" stroke-dasharray="2.5,2"/>

        <line x1="226" y1="186" x2="328" y2="186" stroke-width="1.4" opacity="0.8"/>
        <line x1="226" y1="190" x2="328" y2="190" stroke-width="1.4" opacity="0.8"/>
        <line x1="258" y1="184" x2="296" y2="184" stroke-width="2"/>
        <text x="277" y="180" class="fp-furn-label" fill="#0F6E6E" paint-order="stroke" stroke="#FCFBF8" stroke-width="2.5">厨房玻璃推拉门</text>

        <line x1="328.5" y1="156" x2="328.5" y2="214" stroke-width="1.2" stroke-dasharray="4,2"/>
        <line x1="331.5" y1="156" x2="331.5" y2="214" stroke-width="1.2" stroke-dasharray="4,2"/>

        <line x1="170" y1="224" x2="170" y2="248" stroke-width="1.4"/>
        <path d="M 146 224 A 24 24 0 0 0 170 248" stroke-width="1" stroke-dasharray="2.5,2"/>

        <line x1="328.5" y1="220" x2="328.5" y2="374" stroke-width="1.3"/>
        <line x1="331.5" y1="220" x2="331.5" y2="374" stroke-width="1.3"/>
        <line x1="330" y1="276" x2="330" y2="324" stroke-width="2.4"/>

        <line x1="298" y1="530.5" x2="372" y2="530.5" stroke-width="1.3"/>
        <line x1="298" y1="533.5" x2="372" y2="533.5" stroke-width="1.3"/>
        <line x1="322" y1="532" x2="352" y2="532" stroke-width="2.4"/>
      </g>

      <!-- 设备平台方形烟道、阳台双立管、公卫管井、小阳台地漏 -->
      <rect x="333" y="96" width="16" height="16" fill="#FFFFFF" stroke="#1B232A" stroke-width="1.2"/>
      <circle cx="341" cy="104" r="4" fill="none" stroke="#1B232A" stroke-width="1"/>
      <circle cx="338" cy="386" r="3.8" fill="#FFFFFF" stroke="#0F6E6E" stroke-width="1.4"/>
      <circle cx="348" cy="386" r="3.8" fill="#FFFFFF" stroke="#0F6E6E" stroke-width="1.4"/>
      <rect x="122" y="298" width="12" height="24" fill="#DEDAD0" stroke="#52606D" stroke-width="1"/>
      <circle cx="380" cy="542" r="3.8" fill="#FFFFFF" stroke="#0F6E6E" stroke-width="1.4"/>

      ${!isRemodel ? `
        <text x="134" y="578" class="fp-sub">主卧飘窗</text>
        <text x="232" y="578" class="fp-sub">次卧飘窗</text>
      ` : ''}
      <text x="336" y="549" class="fp-sub">小阳台</text>
    </g>

    <!-- 4. 房间名称与照片数标签 -->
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

  // Map view mode switcher (SVG Original / Remodel Plan / Original Photo / Remodel vs Original Compare)
  $('mapModeTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-map-mode]');
    if (!btn) return;
    const mode = btn.dataset.mapMode;
    state.mapMode = mode;
    $('mapViews').dataset.mode = mode;
    $('mapModeTabs').querySelectorAll('[data-map-mode]').forEach((b) => b.classList.toggle('active', b === btn));
    $('btnToggleFurniture').classList.toggle('hidden', mode === 'orig');
    const isRemodel = mode === 'remodel' || mode === 'compare';
    $('remodelBanner').classList.toggle('hidden', !isRemodel);
    document.querySelectorAll('.remodel-legend-item').forEach((el) => el.classList.toggle('hidden', !isRemodel));
    renderFloorplanSvg();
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
