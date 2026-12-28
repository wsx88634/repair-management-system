/**
 * 叫修輔助管理系統 - 全功能 Apps Script 後端 API (免帳號混淆與防溯回增強版)
 * 部署設定提醒：
 * 1. 執行身分 (Execute as)：以我的身分執行 (Me)
 * 2. 誰可以存取 (Who has access)：任何人 (Anyone)
 */

const SPREADSHEET_ID = "1MkdyLZ2BRIHcS7WwwklWE47g6h7PJFafq8-cP4wmvn8"; // 若指定試算表ID可精準鎖定；若留空自動選取雲端最新建立的「叫修管理系統資料庫」
const TICKET_SHEET_NAME = "叫修單據紀錄";
const SYSTEM_SHEET_NAME = "系統設定與團隊";
const INVENTORY_SHEET_NAME = "庫存零件主檔";
const INVENTORY_LOG_SHEET_NAME = "庫存異動紀錄";
const INVENTORY_ORDERS_SHEET_NAME = "庫存出貨單";
const INVENTORY_IN_ORDERS_SHEET_NAME = "庫存進貨單";
const INVENTORY_CATALOG_SHEET_NAME = "零件料號目錄";
const PRICE_LIST_SHEET_NAME = "零件價格冊";
const TABLET_CLIENTS_SHEET_NAME = "藥片客戶庫存";
const QUOTE_HISTORY_SHEET_NAME = "報價單歷史庫";
const EQUIPMENT_SHEET_NAME = "設備主檔";

// 全站後端權限驗證設定（僅存於 Google Apps Script 後端，不暴露於前端網頁）
const ADMIN_LOGIN_PASSWORD = "54839497";
const AUTH_SALT = "INNO_REPAIR_2026_SECURE_SALT_V1";

// LINE Bot 自動報修設定
const LINE_PASSCODE = "888"; // 通關密語 (包含此暗號且包含 報修/叫修/派工 才會自動進件)
const LINE_CHANNEL_ACCESS_TOKEN = "3MCMc4/f/yB96MxkBtKm5E49QTR3ybLSt0VP+WkUaLWkHziBuUbybaYg9vIK7Ab2/5o5ENV4D8EFUmThyG6TylE5g31yH0tVxUlU40KZOPP32OxjljOVKktKxk6PT4Br3AEMcVkXu6RX209/5zwRSQdB04t89/1O/w1cDnyilFU=";

// 鎖定通知目標（支援「綁定通知人888」私訊推播給個人省 28 倍額度，或「綁定工程群組888」推播給群組）
const ENGINEER_GROUP_ID = "";
const BIND_ENGINEER_GROUP_CMD = "綁定工程群組888";
const BIND_PERSONAL_NOTIFY_CMD = "綁定通知人888";
const PUBLIC_STATUS_BASE_URL = "https://repair-management-system-nu.vercel.app/status.html";
const PUBLIC_REPORT_BASE_URL = "https://repair-management-system-nu.vercel.app/report.html";

// 預設真實工程師團隊名單 (9 位團隊成員)
const DEFAULT_ENGINEERS = ["廖聖典 Max", "劉峻宇 Otto", "陳柏凱 Kevin", "林正賢 Jeff", "陳祐嘉 Dean", "邱信豪 Mars", "楊棟嘉 Ken", "劉明忠 Yuie", "葉幸忠 Sc.yeh"];

/**
 * 取得或建立主資料表 (自動找尋最新更新的叫修資料庫，防止讀取到舊同名表格)
 */
function getEquipmentSheet(existingSs) {
  const ss = existingSs || getDbSheets().ss;
  let eqSheet = ss.getSheetByName(EQUIPMENT_SHEET_NAME);
  if (!eqSheet) {
    eqSheet = ss.insertSheet(EQUIPMENT_SHEET_NAME);
    const headers = [
      "設備序號 (serialNumber)", "客戶名稱 (customer)", "統一編號 (taxId)", "聯絡人 (contactName)",
      "聯絡電話 (phone)", "地址 (address)", "廠牌 (brand)", "機型 (model)", "備註 (note)", "最後更新 (updatedAt)"
    ];
    eqSheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold").setBackground("#0f1b44").setFontColor("#ffffff");
    eqSheet.setFrozenRows(1);
  }
  return { ss, eqSheet };
}

function makeEquipmentQrSig(sn) {
  const clean = String(sn || "").trim().toUpperCase();
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, "EQQR|" + clean + "|" + AUTH_SALT);
  return raw.map(b => ("0" + ((b < 0 ? b + 256 : b).toString(16))).slice(-2)).join("").slice(0, 12);
}

function buildEquipmentQrUrl(sn) {
  const clean = String(sn || "").trim();
  return PUBLIC_REPORT_BASE_URL + "?sn=" + encodeURIComponent(clean) + "&k=" + encodeURIComponent(makeEquipmentQrSig(clean));
}

function inferModelFromSerialPrefix(sn) {
  const u = String(sn || "").trim().toUpperCase();
  if (!u) return { brand: "", model: "" };
  const rules = [
    // 精準 5 碼原廠序號前綴規則（優先比對）
    [/^E61SJ/, "Rational", "ICP 61"],
    [/^E11SJ/, "Rational", "ICP 101"],
    [/^E21SJ/, "Rational", "ICP 201"],
    [/^E22SJ/, "Rational", "ICP 202"],
    [/^E61S[HI]/, "Rational", "SCC WE 61"],
    [/^E11S[HI]/, "Rational", "SCC WE 101"],
    [/^E21S[HI]/, "Rational", "SCC WE 201"],
    [/^E22S[HI]/, "Rational", "SCC WE 202"],
    [/^E61SG/, "Rational", "SCC 61"],
    [/^E11SG/, "Rational", "SCC 101"],
    [/^E21SG/, "Rational", "SCC 201"],
    [/^E22SG/, "Rational", "SCC 202"],
    // 通用 3 碼前綴備援
    [/^E60/, "Rational", "SCC XS / ICP XS"],
    [/^E61/, "Rational", "ICP 61 / SCC 61"],
    [/^E62/, "Rational", "ICP 62 / SCC 62"],
    [/^E11/, "Rational", "ICP 101 / SCC 101"],
    [/^E12/, "Rational", "ICP 102 / SCC 102"],
    [/^E21/, "Rational", "ICP 201 / SCC 201"],
    [/^E22/, "Rational", "ICP 202 / SCC 202"],
    [/^G61/, "Rational", "ICP 61G / SCC 61G"],
    [/^G62/, "Rational", "ICP 62G / SCC 62G"],
    [/^G11/, "Rational", "ICP 101G / SCC 101G"],
    [/^G12/, "Rational", "ICP 102G / SCC 102G"],
    [/^G21/, "Rational", "ICP 201G / SCC 201G"],
    [/^G22/, "Rational", "ICP 202G / SCC 202G"]
  ];
  for (let i = 0; i < rules.length; i++) {
    if (rules[i][0].test(u)) return { brand: rules[i][1], model: rules[i][2] };
  }
  return { brand: "", model: "" };
}

function getDbSheets() {
  let ss;
  if (SPREADSHEET_ID && SPREADSHEET_ID.trim() !== "") {
    ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  } else {
    const files = DriveApp.getFilesByName("叫修管理系統資料庫");
    let latestFile = null;
    let latestTime = 0;
    while (files.hasNext()) {
      const file = files.next();
      const updated = file.getLastUpdated().getTime();
      if (updated > latestTime) {
        latestTime = updated;
        latestFile = file;
      }
    }
    if (latestFile) {
      ss = SpreadsheetApp.open(latestFile);
    } else {
      ss = SpreadsheetApp.create("叫修管理系統資料庫");
    }
  }

  // 1. 單據工作表
  let ticketSheet = ss.getSheetByName(TICKET_SHEET_NAME);
  if (!ticketSheet) {
    ticketSheet = ss.insertSheet(TICKET_SHEET_NAME);
    const headers = [
      "單號 (id)",
      "報修日期 (reportTime)",
      "客戶名稱 (customer)",
      "設備機型 (model)",
      "負責工程師 (engineer)",
      "時效天數 (slaDays)",
      "當前狀態 (status)",
      "完成日期 (completedDate)",
      "報價進度 (quoteState)",
      "是否封存 (isArchived)",
      "詳細備註與資訊 (details)",
      "附件圖片 (attachments JSON)",
      "最後更新時間",
      "問題狀況 (issue)",
      "活動歷程 (logs JSON)",
      "維修備註 (repairNote)",
      "設備序號 (serialNumber)"
    ];
    ticketSheet.appendRow(headers);
    ticketSheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#1e293b").setFontColor("#ffffff");
    ticketSheet.setFrozenRows(1);
  } else if (ticketSheet.getLastColumn() < 17) {
    ticketSheet.getRange(1, 17).setValue("設備序號 (serialNumber)").setFontWeight("bold").setBackground("#1e293b").setFontColor("#ffffff");
  }

  // 2. 系統與團隊工作表
  let sysSheet = ss.getSheetByName(SYSTEM_SHEET_NAME);
  if (!sysSheet) {
    sysSheet = ss.insertSheet(SYSTEM_SHEET_NAME);
    sysSheet.appendRow(["設定項目", "內容 (JSON / Text)"]);
    sysSheet.getRange(1, 1, 1, 2).setFontWeight("bold").setBackground("#1e293b").setFontColor("#ffffff");
    sysSheet.setFrozenRows(1);
    sysSheet.appendRow(["engineers", JSON.stringify(DEFAULT_ENGINEERS)]);
  }

  return { ss, ticketSheet, sysSheet };
}

/**
 * 取得或建立「庫存零件主檔」與「庫存異動紀錄」工作表（共用同一份 Google 試算表）
 */
function getInventorySheets(existingSs) {
  const ss = existingSs || getDbSheets().ss;

  let invSheet = ss.getSheetByName(INVENTORY_SHEET_NAME);
  if (!invSheet) {
    invSheet = ss.insertSheet(INVENTORY_SHEET_NAME);
    const invHeaders = [
      "ID", "料號 (code)", "品名 (name)", "品牌分類 (category)", "倉庫分區 (warehouse)",
      "儲位編號 (location)", "現有庫存 (quantity)", "安全庫存 (min_stock)", "單位 (measure)",
      "進價 (price_in)", "售價 (price_out)", "條碼 (barcode)", "圖片網址 (image_url)", "最後更新時間"
    ];
    invSheet.appendRow(invHeaders);
    invSheet.getRange(1, 1, 1, invHeaders.length).setFontWeight("bold").setBackground("#0f1b44").setFontColor("#ffffff");
    invSheet.setFrozenRows(1);
  }

  let logSheet = ss.getSheetByName(INVENTORY_LOG_SHEET_NAME);
  if (!logSheet) {
    logSheet = ss.insertSheet(INVENTORY_LOG_SHEET_NAME);
    const logHeaders = [
      "異動時間", "類型", "倉庫分區", "料號", "品名", "異動量", "異動後庫存", "關聯叫修單號", "經手人/工程師", "備註", "出貨店家"
    ];
    logSheet.appendRow(logHeaders);
    logSheet.getRange(1, 1, 1, logHeaders.length).setFontWeight("bold").setBackground("#0f1b44").setFontColor("#ffffff");
    logSheet.setFrozenRows(1);
  }

  let orderSheet = ss.getSheetByName(INVENTORY_ORDERS_SHEET_NAME);
  if (!orderSheet) {
    orderSheet = ss.insertSheet(INVENTORY_ORDERS_SHEET_NAME);
    const orderHeaders = [
      "出貨單號", "出貨日期", "出貨店家名稱", "領料工程師/經手人", "關聯叫修單號", "備註", "品項明細 JSON", "最後更新時間", "倉庫分區"
    ];
    orderSheet.appendRow(orderHeaders);
    orderSheet.getRange(1, 1, 1, orderHeaders.length).setFontWeight("bold").setBackground("#0f1b44").setFontColor("#ffffff");
    orderSheet.setFrozenRows(1);
  }

  let inOrderSheet = ss.getSheetByName(INVENTORY_IN_ORDERS_SHEET_NAME);
  if (!inOrderSheet) {
    inOrderSheet = ss.insertSheet(INVENTORY_IN_ORDERS_SHEET_NAME);
    const inOrderHeaders = [
      "進貨單號", "進貨日期", "進貨名稱/廠商", "經手人", "備註", "品項明細 JSON", "最後更新時間", "倉庫分區"
    ];
    inOrderSheet.appendRow(inOrderHeaders);
    inOrderSheet.getRange(1, 1, 1, inOrderHeaders.length).setFontWeight("bold").setBackground("#065f46").setFontColor("#ffffff");
    inOrderSheet.setFrozenRows(1);
  }

  let catalogSheet = ss.getSheetByName(INVENTORY_CATALOG_SHEET_NAME);
  if (!catalogSheet) {
    catalogSheet = ss.insertSheet(INVENTORY_CATALOG_SHEET_NAME);
    const catHeaders = ["料號 (code)", "品名 (name)", "品牌分類 (category)", "單位 (measure)", "取代料號 (replaceCode)"];
    catalogSheet.appendRow(catHeaders);
    catalogSheet.getRange(1, 1, 1, catHeaders.length).setFontWeight("bold").setBackground("#1e3a5f").setFontColor("#ffffff");
    catalogSheet.setFrozenRows(1);
  } else if (catalogSheet.getLastColumn() < 5) {
    catalogSheet.getRange(1, 5).setValue("取代料號 (replaceCode)").setFontWeight("bold").setBackground("#1e3a5f").setFontColor("#ffffff");
  }

  return { ss, invSheet, logSheet, orderSheet, inOrderSheet, catalogSheet };
}

/**
 * 取得或建立「零件價格冊」工作表（依照品牌分類與料號編碼自動排序）
 */
function getPriceListSheet(existingSs) {
  const ss = existingSs || getDbSheets().ss;
  let priceSheet = ss.getSheetByName(PRICE_LIST_SHEET_NAME);
  if (!priceSheet) {
    priceSheet = ss.insertSheet(PRICE_LIST_SHEET_NAME);
    const headers = [
      "ID", "品牌分類", "產品料號", "品名", "未稅標價", "取代料號", "備註", "最後更新時間"
    ];
    priceSheet.appendRow(headers);
    priceSheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#0f1b44").setFontColor("#ffffff");
    priceSheet.setFrozenRows(1);
  }
  return { ss, priceSheet };
}

/**
 * 取得或建立「藥片客戶庫存」工作表（單筆客戶精準更新，多人不互蓋）
 */
function getTabletClientsSheet(existingSs) {
  const ss = existingSs || getDbSheets().ss;
  let tabletSheet = ss.getSheetByName(TABLET_CLIENTS_SHEET_NAME);
  if (!tabletSheet) {
    tabletSheet = ss.insertSheet(TABLET_CLIENTS_SHEET_NAME);
    const headers = [
      "客戶ID (id)", "客戶名稱 (clientName)", "統一編號 (taxId)", "聯絡人 (contactName)",
      "聯絡電話 (contactPhone)", "縣市 (city)", "行政區 (district)", "詳細地址 (detail)",
      "設備與藥片紀錄 (machines JSON)", "最後更新時間 (lastUpdate)"
    ];
    tabletSheet.appendRow(headers);
    tabletSheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#0f1b44").setFontColor("#ffffff");
    tabletSheet.setFrozenRows(1);
  }
  return { ss, tabletSheet };
}

/**
 * 取得或建立「報價單歷史庫」工作表（單筆精準新增／更新，支援歷史查詢與複製另存重報）
 */
function getQuoteHistorySheet(existingSs) {
  const ss = existingSs || getDbSheets().ss;
  let quoteSheet = ss.getSheetByName(QUOTE_HISTORY_SHEET_NAME);
  if (!quoteSheet) {
    quoteSheet = ss.insertSheet(QUOTE_HISTORY_SHEET_NAME);
    const headers = [
      "報價ID (id)", "報價日期 (quoteDate)", "客戶名稱 (customerName)", "設備機型 (equipmentName)",
      "設備序號 (serialNumber)", "關聯叫修單號 (ticketId)", "承辦人 (handlerName)", "含稅總計 (grandTotal)",
      "狀態標籤 (saveStatus)", "明細摘要 (itemSummary)", "完整表單資料 (formJson)", "最後更新時間 (updatedAt)"
    ];
    quoteSheet.appendRow(headers);
    quoteSheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#0f1b44").setFontColor("#ffffff");
    quoteSheet.setFrozenRows(1);
  }
  return { ss, quoteSheet };
}

function compareSkuNatural(a, b) {
  const ba = String(a.brand || "").trim();
  const bb = String(b.brand || "").trim();
  if (ba !== bb) return ba.localeCompare(bb, "zh-TW");
  const ca = String(a.code || "").trim().toUpperCase();
  const cb = String(b.code || "").trim().toUpperCase();
  return ca.localeCompare(cb, "en", { numeric: true, sensitivity: "base" });
}

function writeSortedPriceListToSheet(priceSheet, list, nowStr) {
  const sorted = (list || []).slice().sort(compareSkuNatural);
  const lastRow = priceSheet.getLastRow();
  if (lastRow > 1) {
    priceSheet.getRange(2, 1, lastRow - 1, 8).clearContent();
  }
  if (sorted.length > 0) {
    const rows = sorted.map(it => [
      String(it.id || ("PL-" + String(it.code || "").trim())),
      String(it.brand || "Rational 蒸烤箱"),
      String(it.code || "").trim(),
      String(it.name || "").trim(),
      Number(it.price) || 0,
      String(it.replaceCode || "").trim(),
      String(it.note || "").trim(),
      String(it.updatedAt || nowStr)
    ]);
    priceSheet.getRange(2, 1, rows.length, 8).setValues(rows);
  }
  return sorted;
}

/**
 * 安全雜湊與權限憑證工具 (SHA-256)
 */
function sha256Hex(str) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(str || ""), Utilities.Charset.UTF_8);
  return digest.map(b => ("0" + ((b < 0 ? b + 256 : b).toString(16))).slice(-2)).join("");
}

function getSystemAuthState(sysSheet) {
  let engineers = [...DEFAULT_ENGINEERS];
  let engineerAccounts = {};
  let adminTokenVersion = 1;
  const sysData = sysSheet.getDataRange().getValues();
  for (let i = 1; i < sysData.length; i++) {
    const key = String(sysData[i][0] || "").trim();
    const val = sysData[i][1];
    if (key === "engineers" && val) {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed) && parsed.length >= 1) engineers = parsed;
      } catch (ex) {}
    } else if (key === "engineer_accounts" && val) {
      try {
        const parsedAcc = JSON.parse(val);
        if (parsedAcc && typeof parsedAcc === "object") engineerAccounts = parsedAcc;
      } catch (ex) {}
    } else if (key === "admin_token_version" && val) {
      const n = Number(val);
      if (n >= 1) adminTokenVersion = n;
    }
  }
  return { engineers, engineerAccounts, adminTokenVersion };
}

function makeAdminToken(ver) {
  const v = Number(ver) || 1;
  const sig = sha256Hex("admin|" + ADMIN_LOGIN_PASSWORD + "|" + v + "|" + AUTH_SALT);
  return "admin|" + v + "|" + sig;
}

function makeEngineerToken(engName, pwd, ver) {
  const v = Number(ver) || 1;
  const sig = sha256Hex("eng|" + engName + "|" + String(pwd || "1234") + "|" + v + "|" + AUTH_SALT);
  return "eng|" + encodeURIComponent(engName) + "|" + v + "|" + sig;
}

function verifyAuthToken(token, sysSheet) {
  const raw = String(token || "").trim();
  if (!raw) return { ok: false };
  const parts = raw.split("|");
  const state = getSystemAuthState(sysSheet);

  if (parts[0] === "admin" && parts.length === 3) {
    const ver = Number(parts[1]) || 0;
    if (ver !== state.adminTokenVersion) return { ok: false };
    const expected = makeAdminToken(state.adminTokenVersion);
    if (raw === expected) return { ok: true, role: "admin" };
    return { ok: false };
  }

  if (parts[0] === "eng" && parts.length === 4) {
    let engName = "";
    try { engName = decodeURIComponent(parts[1]); } catch (ex) { return { ok: false }; }
    const ver = Number(parts[2]) || 0;
    const acc = state.engineerAccounts[engName] || { password: "1234", active: true, tokenVersion: 1 };
    if (acc.active === false) return { ok: false };
    const accVer = Number(acc.tokenVersion) || 1;
    if (ver !== accVer) return { ok: false };
    const expected = makeEngineerToken(engName, String(acc.password || "1234").trim(), accVer);
    if (raw === expected) return { ok: true, role: "engineer", engineer: engName };
    return { ok: false };
  }

  return { ok: false };
}

function makeGroupStatusSig(groupId) {
  return sha256Hex("grp_status|" + String(groupId || "").trim() + "|" + AUTH_SALT).slice(0, 16);
}

function buildGroupStatusUrl(groupId) {
  const g = String(groupId || "").trim();
  if (!g) return PUBLIC_STATUS_BASE_URL;
  return PUBLIC_STATUS_BASE_URL + "?g=" + encodeURIComponent(g) + "&s=" + makeGroupStatusSig(g);
}

function getLineGroupNamesMap(sysSheet) {
  try {
    const raw = getSystemSetting(sysSheet, "LINE_GROUP_NAMES_MAP");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch (e) {}
  return {};
}

function saveLineGroupNameMapping(sysSheet, groupId, groupName) {
  if (!sysSheet || !groupId || !groupName) return;
  const map = getLineGroupNamesMap(sysSheet);
  if (map[groupId] !== groupName) {
    map[groupId] = groupName;
    saveSystemSetting(sysSheet, "LINE_GROUP_NAMES_MAP", JSON.stringify(map));
  }
}

/**
 * 取得客戶群組自動歸屬規則（支援 A+C：關鍵字自動歸屬 + 單筆手動指定/隱藏）
 */
function getCustomerGroupRules(sysSheet) {
  const groupMap = getLineGroupNamesMap(sysSheet);
  const lockedEngId = String(getSystemSetting(sysSheet, "LOCKED_ENGINEER_GROUP_ID") || ENGINEER_GROUP_ID || "").trim();
  let saved = null;
  try {
    const raw = getSystemSetting(sysSheet, "CUSTOMER_GROUP_RULES");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) saved = parsed;
    }
  } catch (e) {}

  if (saved) {
    return saved.map(r => {
      const gid = String(r.groupId || "").trim();
      const gname = String(r.groupName || groupMap[gid] || "").trim();
      const kws = Array.isArray(r.keywords)
        ? r.keywords.map(k => String(k || "").trim()).filter(Boolean)
        : String(r.keywords || "").split(/[,，、\n]+/).map(k => k.trim()).filter(Boolean);
      return {
        groupId: gid,
        groupName: gname,
        keywords: kws,
        enabled: r.enabled !== false,
        statusUrl: gid ? buildGroupStatusUrl(gid) : ""
      };
    }).filter(r => r.groupId || r.groupName);
  }

  // 尚未儲存自訂規則時，自動從已知的 LINE 客戶群組建立智慧預設規則
  const defaults = [];
  Object.keys(groupMap).forEach(gid => {
    if (!gid || gid === lockedEngId) return;
    const gname = String(groupMap[gid] || "").trim();
    if (!gname) return;
    let kws = [];
    if (/金色三麥/.test(gname)) kws = ["金色三麥", "微兜", "PETIT DOUX", "麥漢堡"];
    else if (/卡啡那|咖啡那|caffaina/i.test(gname)) kws = ["卡啡那", "咖啡那", "CAFFAINA"];
    else if (/mini\.?\s*d/i.test(gname)) kws = ["MINI.D", "MINI D", "MINID"];
    defaults.push({
      groupId: gid,
      groupName: gname,
      keywords: kws,
      enabled: kws.length > 0,
      statusUrl: buildGroupStatusUrl(gid)
    });
  });
  return defaults;
}

/**
 * 判斷單筆叫修單是否應顯示於指定客戶群組的查詢系統（status.html 與群組「查進度」共用）
 * 優先序：1. [PUBLIC_HIDE] 強制隱藏 → 2. [PUBLIC_GID:xxx] 單筆手動指定 → 3. 原客戶群組 LINE 進件 → 4. 關鍵字自動歸屬
 */
function doesTicketRowBelongToCustomerGroup(row, targetGroupId, targetGroupName, rules, lockedEngGroupId) {
  if (!row || !row[0] || !targetGroupId) return false;
  const detailsStr = String(row[10] || "");

  // 1. 單筆強制隱藏
  if (detailsStr.indexOf("[PUBLIC_HIDE]") !== -1) return false;

  // 2. 單筆手動指定公開群組（選項 C）
  const explicitMatch = detailsStr.match(/\[PUBLIC_GID:([^\]]+)\]/);
  if (explicitMatch) {
    return String(explicitMatch[1] || "").trim() === targetGroupId;
  }

  // 3. 原客戶群組 LINE 直接進件
  const nameTag = (targetGroupName && targetGroupName !== "客戶群組") ? ("【LINE 自動進件｜" + targetGroupName + "】") : "";
  const gidTag = "[GID:" + targetGroupId + "]";
  if ((nameTag && detailsStr.indexOf(nameTag) !== -1) || detailsStr.indexOf(gidTag) !== -1) {
    return true;
  }

  // 4. 關鍵字自動歸屬（選項 A：僅針對工程群組報修或手動建單，不跨搶其他客戶群組原單）
  const sourceGidMatch = detailsStr.match(/\[GID:([^\]]+)\]/);
  if (sourceGidMatch) {
    const srcGid = String(sourceGidMatch[1] || "").trim();
    if (srcGid && srcGid !== targetGroupId && (!lockedEngGroupId || srcGid !== lockedEngGroupId)) {
      return false;
    }
  }

  const rule = (rules || []).find(r => r && r.enabled !== false && String(r.groupId || "").trim() === targetGroupId);
  if (!rule || !Array.isArray(rule.keywords) || rule.keywords.length === 0) return false;

  const customerLow = String(row[2] || "").trim().toLowerCase();
  if (!customerLow) return false;
  const matchedKw = rule.keywords.some(kw => {
    const k = String(kw || "").trim().toLowerCase();
    return k && customerLow.indexOf(k) !== -1;
  });
  if (!matchedKw) return false;

  // 避免過度撈出陳年舊封存單：所有「未完修／進行中」或「2026-12-01 起之近期單」皆自動納入
  const rawStatus = String(row[6] || "未執行").trim();
  const isArchived = row[9] === true || row[9] === "TRUE";
  const reportTime = row[1] ? formatDateOnly(row[1]) : "";
  const isDone = rawStatus === "完修" || rawStatus === "取消叫修";
  if (!isArchived && !isDone) return true;
  if (reportTime && reportTime >= "2026-12-01") return true;
  return false;
}

function mapTicketRowToPublicStatus(row) {
  const id = String(row[0] || "").trim();
  const reportTime = row[1] ? formatDateOnly(row[1]) : "";
  const customer = String(row[2] || "").trim();
  const model = String(row[3] || "").trim();
  const engineer = String(row[4] || "未指派").trim();
  const rawStatus = String(row[6] || "未執行").trim();
  const completedDate = row[7] ? formatDateOnly(row[7]) : "";
  const quoteState = String(row[8] || "").trim();
  const isArchived = Boolean(row[9] === true || row[9] === "TRUE" || row[9] === "true");
  const detailsStr = String(row[10] || "");
  const firstLineIssue = detailsStr.trim() ? detailsStr.trim().split("\n")[0].trim() : "";
  const issue = (row[13] !== undefined && String(row[13]).trim() !== "") ? String(row[13]).trim() : firstLineIssue;

  let stageCode = 1;
  let stageLabel = "已受理，排程派工中";
  if (rawStatus === "完修") {
    stageCode = 4;
    stageLabel = "已完修結案";
  } else if (rawStatus === "取消叫修") {
    stageCode = 0;
    stageLabel = "已取消叫修";
  } else if (rawStatus === "報價") {
    stageCode = 3;
    if (quoteState === "同意報價") {
      stageLabel = "報價中（已同意報價，備料排修中）";
    } else if (quoteState === "已報價") {
      stageLabel = "報價中（已提供報價，待貴司確認）";
    } else {
      stageLabel = "報價中（評估報價中）";
    }
  } else if (rawStatus === "未完成 / 另約時間" || rawStatus === "未完成 另約時間") {
    stageCode = 2;
    stageLabel = "工程師安排處理（另約時間複檢）";
  } else if (engineer && engineer !== "未指派") {
    stageCode = 2;
    stageLabel = "工程師安排處理";
  }

  return {
    id: id,
    reportTime: reportTime,
    customer: customer,
    model: model,
    issue: issue,
    stageCode: stageCode,
    stageLabel: stageLabel,
    quoteState: rawStatus === "報價" ? (quoteState || "未報價") : "",
    completedDate: (rawStatus === "完修" || rawStatus === "取消叫修") ? completedDate : "",
    isArchived: isArchived
  };
}

/**
 * GET 請求處理器
 */
function doGet(e) {
  const action = e && e.parameter && e.parameter.action ? e.parameter.action : "getData";
  const token = e && e.parameter && e.parameter.token ? String(e.parameter.token) : "";

  if (action === "ping") {
    return respondJSON({ status: "success", message: "叫修系統 API 運作正常 (Execute as Me 免混淆)" });
  }

  // 客戶端公開：依設備序號查詢機型（嚴格脫敏，僅回傳機型／廠牌，絕不外洩任何客戶個資）
  if (action === "lookupEquipmentModel") {
    try {
      const sn = e && e.parameter && e.parameter.sn ? String(e.parameter.sn).trim() : "";
      if (!sn || sn.length < 3) return respondJSON({ status: "success", model: "", brand: "", source: "" });
      const { ss, ticketSheet } = getDbSheets();
      const snUp = sn.toUpperCase();
      // 1. 優先查設備主檔
      const { eqSheet } = getEquipmentSheet(ss);
      const eqRows = eqSheet.getDataRange().getValues();
      for (let i = 1; i < eqRows.length; i++) {
        if (String(eqRows[i][0] || "").trim().toUpperCase() === snUp) {
          return respondJSON({
            status: "success",
            model: String(eqRows[i][7] || "").trim(),
            brand: String(eqRows[i][6] || "").trim(),
            source: "設備主檔"
          });
        }
      }
      // 2. 查歷史叫修紀錄（僅回傳機型，不回傳客戶名稱）
      const tRows = ticketSheet.getDataRange().getValues();
      for (let i = tRows.length - 1; i >= 1; i--) {
        if (String(tRows[i][16] || "").trim().toUpperCase() === snUp && String(tRows[i][3] || "").trim()) {
          return respondJSON({
            status: "success",
            model: String(tRows[i][3] || "").trim(),
            brand: "",
            source: "歷史紀錄"
          });
        }
      }
      // 3. 依原廠序號前綴規則推判（Rational 等）
      const inferred = inferModelFromSerialPrefix(snUp);
      return respondJSON({ status: "success", model: inferred.model, brand: inferred.brand, source: inferred.model ? "序號規則" : "" });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  // 客戶端公開：透過機身專屬動態 QR 碼 (sn + k) 讀取最新綁定之客戶與機台資料（設備轉賣改客戶免重印貼紙）
  if (action === "resolveEquipmentQr") {
    try {
      const sn = e && e.parameter && e.parameter.sn ? String(e.parameter.sn).trim() : "";
      const k = e && e.parameter && e.parameter.k ? String(e.parameter.k).trim() : "";
      if (!sn || !k || k !== makeEquipmentQrSig(sn)) {
        return respondJSON({ status: "unauthorized", message: "此設備報修 QR 碼驗證無效，請改用手動填寫報修。" });
      }
      const { ss } = getDbSheets();
      const { eqSheet } = getEquipmentSheet(ss);
      const eqRows = eqSheet.getDataRange().getValues();
      const snUp = sn.toUpperCase();
      for (let i = 1; i < eqRows.length; i++) {
        if (String(eqRows[i][0] || "").trim().toUpperCase() === snUp) {
          return respondJSON({
            status: "success",
            equipment: {
              serialNumber: String(eqRows[i][0] || "").trim(),
              customer: String(eqRows[i][1] || "").trim(),
              taxId: String(eqRows[i][2] || "").trim(),
              contactName: String(eqRows[i][3] || "").trim(),
              phone: String(eqRows[i][4] || "").trim(),
              address: String(eqRows[i][5] || "").trim(),
              brand: String(eqRows[i][6] || "").trim(),
              model: String(eqRows[i][7] || "").trim()
            }
          });
        }
      }
      const inferred = inferModelFromSerialPrefix(snUp);
      return respondJSON({
        status: "success",
        equipment: { serialNumber: sn, customer: "", taxId: "", contactName: "", phone: "", address: "", brand: inferred.brand, model: inferred.model }
      });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  // 管理者專用：取得設備序號主檔與所有動態 QR 碼網址
  if (action === "getEquipmentList") {
    try {
      const { ss, sysSheet } = getDbSheets();
      const auth = verifyAuthToken(token, sysSheet);
      if (!auth.ok || auth.role !== "admin") {
        return respondJSON({ status: "unauthorized", message: "未授權存取，請先登入管理者帳號" });
      }
      const { eqSheet } = getEquipmentSheet(ss);
      const rows = eqSheet.getDataRange().getValues();
      const list = [];
      for (let i = 1; i < rows.length; i++) {
        const sn = String(rows[i][0] || "").trim();
        if (!sn) continue;
        list.push({
          serialNumber: sn,
          customer: String(rows[i][1] || "").trim(),
          taxId: String(rows[i][2] || "").trim(),
          contactName: String(rows[i][3] || "").trim(),
          phone: String(rows[i][4] || "").trim(),
          address: String(rows[i][5] || "").trim(),
          brand: String(rows[i][6] || "").trim(),
          model: String(rows[i][7] || "").trim(),
          note: String(rows[i][8] || "").trim(),
          updatedAt: rows[i][9] ? formatDate(rows[i][9]) : "",
          qrUrl: buildEquipmentQrUrl(sn)
        });
      }
      return respondJSON({ status: "success", equipmentList: list, publicReportUrl: PUBLIC_REPORT_BASE_URL });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  // 客戶端公開安全進度查詢（僅限透過群組專屬加密連結 g+s 查詢該群組自有案件，絕不暴露工程師姓名、內部備註或其他客戶資料）
  if (action === "getPublicStatus") {
    try {
      const { ticketSheet, sysSheet } = getDbSheets();
      const g = e && e.parameter && e.parameter.g ? String(e.parameter.g).trim() : "";
      const s = e && e.parameter && e.parameter.s ? String(e.parameter.s).trim() : "";

      if (g) {
        if (!s || s !== makeGroupStatusSig(g)) {
          return respondJSON({ status: "unauthorized", message: "查詢連結驗證失敗，請使用群組內最新的專屬查詢連結。" });
        }
        const groupMap = getLineGroupNamesMap(sysSheet);
        let groupName = groupMap[g] || getLineGroupName(g) || "";
        if (groupName && groupMap[g] !== groupName) saveLineGroupNameMapping(sysSheet, g, groupName);

        const rules = getCustomerGroupRules(sysSheet);
        const lockedEngId = String(getSystemSetting(sysSheet, "LOCKED_ENGINEER_GROUP_ID") || ENGINEER_GROUP_ID || "").trim();
        const tData = ticketSheet.getDataRange().getValues();
        const matched = [];
        for (let i = tData.length - 1; i >= 1; i--) {
          const row = tData[i];
          if (!row[0]) continue;
          if (doesTicketRowBelongToCustomerGroup(row, g, groupName, rules, lockedEngId)) {
            matched.push(mapTicketRowToPublicStatus(row));
            if (matched.length >= 80) break;
          }
        }
        return respondJSON({
          status: "success",
          mode: "group",
          groupName: groupName || "客戶專屬群組",
          tickets: matched
        });
      }

      return respondJSON({ status: "unauthorized", message: "請透過群組專屬加密連結查詢" });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  // 僅供工程師登入畫面顯示姓名清單，不回傳任何單據、密碼或庫存資料
  if (action === "getEngineerList") {
    try {
      const { sysSheet } = getDbSheets();
      const { engineers, engineerAccounts } = getSystemAuthState(sysSheet);
      const activeEngineers = engineers.filter(name => {
        const acc = engineerAccounts[name];
        return !acc || acc.active !== false;
      });
      return respondJSON({ status: "success", engineers: activeEngineers });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  if (action === "getLineDebugStatus") {
    try {
      const { ss, sysSheet } = getDbSheets();
      const auth = verifyAuthToken(token, sysSheet);
      if (!auth.ok || auth.role !== "admin") {
        return respondJSON({ status: "unauthorized", message: "僅限管理者查詢 LINE 推播狀態" });
      }
      const lockedId = getLockedEngineerGroupId(sysSheet);
      const lockedName = lockedId ? (getLineGroupName(lockedId) || "(無法取得名稱)") : "";
      const rawLocked = String(getSystemSetting(sysSheet, "LOCKED_ENGINEER_GROUP_ID") || "");
      const rawLegacy = String(getSystemSetting(sysSheet, "LINE_GROUP_ID") || "");
      const recentPushLogs = [];
      const pSheet = ss.getSheetByName("推送日誌");
      if (pSheet && pSheet.getLastRow() > 1) {
        const pRows = pSheet.getDataRange().getValues();
        const start = Math.max(1, pRows.length - 15);
        for (let i = pRows.length - 1; i >= start; i--) {
          recentPushLogs.push({ time: String(pRows[i][0] || ""), msg: String(pRows[i][1] || "") });
        }
      }
      return respondJSON({
        status: "success",
        lockedEngineerGroupId: lockedId,
        lockedEngineerGroupName: lockedName,
        rawLockedSetting: rawLocked,
        rawLegacySetting: rawLegacy,
        recentPushLogs: recentPushLogs
      });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  if (action === "getPriceList") {
    try {
      const { ss, sysSheet } = getDbSheets();
      const auth = verifyAuthToken(token, sysSheet);
      if (!auth.ok) {
        return respondJSON({ status: "unauthorized", message: "未授權存取，請先登入系統" });
      }
      const { priceSheet } = getPriceListSheet(ss);
      const rows = priceSheet.getDataRange().getValues();
      const priceList = [];
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r[0] && !r[2]) continue;
        priceList.push({
          id: String(r[0] || ("PL-" + i)),
          brand: String(r[1] || "Rational 蒸烤箱"),
          code: String(r[2] || ""),
          name: String(r[3] || ""),
          price: Number(r[4]) || 0,
          replaceCode: String(r[5] || ""),
          note: String(r[6] || ""),
          updatedAt: r[7] ? formatDate(r[7]) : ""
        });
      }
      priceList.sort(compareSkuNatural);
      return respondJSON({ status: "success", priceList: priceList });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  if (action === "getTabletClients") {
    try {
      const { ss, sysSheet } = getDbSheets();
      const auth = verifyAuthToken(token, sysSheet);
      if (!auth.ok) {
        return respondJSON({ status: "unauthorized", message: "未授權存取，請先登入系統" });
      }
      const { tabletSheet } = getTabletClientsSheet(ss);
      const rows = tabletSheet.getDataRange().getValues();
      const clients = [];
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r[0] && !r[1]) continue;
        let machines = [];
        try { machines = JSON.parse(String(r[8] || "[]")); } catch (ex) { machines = []; }
        if (!Array.isArray(machines)) machines = [];
        clients.push({
          id: String(r[0] || ("c_" + i)),
          clientName: String(r[1] || ""),
          taxId: String(r[2] || ""),
          contactName: String(r[3] || ""),
          contactPhone: String(r[4] || ""),
          address: {
            city: String(r[5] || ""),
            district: String(r[6] || ""),
            detail: String(r[7] || "")
          },
          machines: machines,
          lastUpdate: Number(r[9]) || Date.now()
        });
      }
      return respondJSON({ status: "success", clients: clients });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  if (action === "getQuoteHistory") {
    try {
      const { ss, sysSheet } = getDbSheets();
      const auth = verifyAuthToken(token, sysSheet);
      if (!auth.ok) {
        return respondJSON({ status: "unauthorized", message: "未授權存取，請先登入系統" });
      }
      const { quoteSheet } = getQuoteHistorySheet(ss);
      const rows = quoteSheet.getDataRange().getValues();
      const quotes = [];
      for (let i = rows.length - 1; i >= 1; i--) {
        const r = rows[i];
        if (!r[0] && !r[2]) continue;
        let formData = {};
        try { formData = JSON.parse(String(r[10] || "{}")); } catch (ex) { formData = {}; }
        quotes.push({
          id: String(r[0] || ("QH-" + i)),
          quoteDate: formatDate(r[1]).slice(0, 10) || String(r[1] || ""),
          customerName: String(r[2] || ""),
          equipmentName: String(r[3] || ""),
          serialNumber: String(r[4] || ""),
          ticketId: String(r[5] || ""),
          handlerName: String(r[6] || ""),
          grandTotal: Number(r[7]) || 0,
          saveStatus: String(r[8] || "草稿"),
          itemSummary: String(r[9] || ""),
          form: formData,
          updatedAt: formatDate(r[11]) || String(r[11] || "")
        });
      }
      return respondJSON({ status: "success", quotes: quotes });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  if (action === "getCustomerGroupRules") {
    try {
      const { sysSheet } = getDbSheets();
      const auth = verifyAuthToken(token, sysSheet);
      if (!auth.ok || auth.role !== "admin") {
        return respondJSON({ status: "unauthorized", message: "未授權存取，請先登入管理者帳號" });
      }
      const rules = getCustomerGroupRules(sysSheet);
      const groupMap = getLineGroupNamesMap(sysSheet);
      const lockedEngId = String(getSystemSetting(sysSheet, "LOCKED_ENGINEER_GROUP_ID") || ENGINEER_GROUP_ID || "").trim();
      const knownGroups = Object.keys(groupMap)
        .filter(gid => gid && gid !== lockedEngId)
        .map(gid => ({
          groupId: gid,
          groupName: String(groupMap[gid] || ""),
          statusUrl: buildGroupStatusUrl(gid)
        }));
      return respondJSON({ status: "success", rules: rules, knownGroups: knownGroups });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  if (action === "getSupervisorStamp") {
    try {
      const { sysSheet } = getDbSheets();
      const auth = verifyAuthToken(token, sysSheet);
      if (!auth.ok || auth.role !== "admin") {
        return respondJSON({ status: "unauthorized", message: "未授權存取，請先登入管理者帳號" });
      }
      const raw = String(getSystemSetting(sysSheet, "EWO_SUPERVISOR_STAMP") || "").trim();
      let stamp = { name: "", sigDataUrl: "", updatedAt: "" };
      if (raw) {
        try { stamp = JSON.parse(raw); } catch (e) {}
      }
      return respondJSON({ status: "success", stamp: stamp });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  if (action === "getInventory") {
    try {
      const { ss, sysSheet } = getDbSheets();
      const auth = verifyAuthToken(token, sysSheet);
      if (!auth.ok) {
        return respondJSON({ status: "unauthorized", message: "未授權存取，請先登入系統" });
      }
      const { invSheet, logSheet, orderSheet, inOrderSheet, catalogSheet } = getInventorySheets(ss);
      const invRows = invSheet.getDataRange().getValues();
      const inventory = [];
      for (let i = 1; i < invRows.length; i++) {
        const r = invRows[i];
        if (!r[0] && !r[1]) continue;
        inventory.push({
          id: String(r[0] || ("INV-" + i)),
          code: String(r[1] || ""),
          name: String(r[2] || ""),
          category: String(r[3] || "其它零件"),
          warehouse: String(r[4] || "南區倉"),
          location: String(r[5] || ""),
          quantity: Number(r[6]) || 0,
          min_stock: Number(r[7]) || 0,
          measure: String(r[8] || "件"),
          price_in: Number(r[9]) || 0,
          price_out: Number(r[10]) || 0,
          barcode: String(r[11] || ""),
          image_url: String(r[12] || ""),
          updated_at: r[13] ? formatDate(r[13]) : ""
        });
      }

      const logRows = logSheet.getDataRange().getValues();
      const inventoryLogs = [];
      const startIdx = Math.max(1, logRows.length - 2500); // 最新 2500 筆異動紀錄
      for (let i = logRows.length - 1; i >= startIdx; i--) {
        const r = logRows[i];
        if (!r[0] && !r[3]) continue;
        inventoryLogs.push({
          time: r[0] ? formatDate(r[0]) : "",
          type: String(r[1] || ""),
          warehouse: String(r[2] || "南區倉"),
          code: String(r[3] || ""),
          name: String(r[4] || ""),
          delta: Number(r[5]) || 0,
          afterQty: Number(r[6]) || 0,
          ticketId: String(r[7] || ""),
          operator: String(r[8] || ""),
          note: String(r[9] || ""),
          customer: String(r[10] || "")
        });
      }

      const orderRows = orderSheet.getDataRange().getValues();
      const inventoryOrders = [];
      for (let i = orderRows.length - 1; i >= 1; i--) {
        const r = orderRows[i];
        if (!r[0]) continue;
        let items = [];
        try { items = JSON.parse(r[6] || "[]"); } catch (ex) { items = []; }
        inventoryOrders.push({
          orderId: String(r[0] || ""),
          shipDate: r[1] ? formatDateOnly(r[1]) : "",
          customer: String(r[2] || ""),
          operator: String(r[3] || ""),
          ticketId: String(r[4] || ""),
          note: String(r[5] || ""),
          items: Array.isArray(items) ? items : [],
          updatedAt: r[7] ? formatDate(r[7]) : "",
          warehouse: String(r[8] || "南區倉")
        });
      }

      const inOrderRows = inOrderSheet.getDataRange().getValues();
      const inventoryInOrders = [];
      for (let i = inOrderRows.length - 1; i >= 1; i--) {
        const r = inOrderRows[i];
        if (!r[0]) continue;
        let items = [];
        try { items = JSON.parse(r[5] || "[]"); } catch (ex) { items = []; }
        inventoryInOrders.push({
          orderId: String(r[0] || ""),
          inDate: r[1] ? formatDateOnly(r[1]) : "",
          supplier: String(r[2] || ""),
          operator: String(r[3] || ""),
          note: String(r[4] || ""),
          items: Array.isArray(items) ? items : [],
          updatedAt: r[6] ? formatDate(r[6]) : "",
          warehouse: String(r[7] || "南區倉")
        });
      }

      const catRows = catalogSheet.getDataRange().getValues();
      const inventoryCatalog = [];
      for (let i = 1; i < catRows.length; i++) {
        const r = catRows[i];
        if (!r[0]) continue;
        inventoryCatalog.push({
          code: String(r[0] || "").trim(),
          name: String(r[1] || "").trim(),
          category: String(r[2] || "其它零件").trim(),
          measure: String(r[3] || "件").trim(),
          replaceCode: String(r[4] || "").trim()
        });
      }

      if (auth.role === "engineer") {
        return respondJSON({ status: "success", inventory: inventory });
      }

      return respondJSON({ status: "success", inventory: inventory, inventoryLogs: inventoryLogs, inventoryOrders: inventoryOrders, inventoryInOrders: inventoryInOrders, inventoryCatalog: inventoryCatalog });
    } catch (err) {
      return respondJSON({ status: "error", message: err.toString() });
    }
  }

  try {
    const { ss, ticketSheet, sysSheet } = getDbSheets();
    const auth = verifyAuthToken(token, sysSheet);
    if (!auth.ok) {
      return respondJSON({ status: "unauthorized", message: "未授權存取，請先登入系統" });
    }

    // 讀取工程師名單與帳號設定
    let engineers = [...DEFAULT_ENGINEERS];
    let engineerAccounts = {};
    const sysData = sysSheet.getDataRange().getValues();
    let sysEngRowIndex = -1;
    for (let i = 1; i < sysData.length; i++) {
      if (sysData[i][0] === "engineers") {
        sysEngRowIndex = i + 1;
        if (sysData[i][1]) {
          try {
            const parsed = JSON.parse(sysData[i][1]);
            if (Array.isArray(parsed) && parsed.length >= 1) {
              engineers = parsed;
            }
          } catch(ex) {}
        }
      } else if (sysData[i][0] === "engineer_accounts") {
        if (sysData[i][1]) {
          try {
            const parsedAcc = JSON.parse(sysData[i][1]);
            if (parsedAcc && typeof parsedAcc === "object") {
              engineerAccounts = parsedAcc;
            }
          } catch(ex) {}
        }
      }
    }

    // 讀取單據（支援 onlyActive=1 極速模式，手機只抓未封存進行中案件，體積縮減 90%+）
    const onlyActive = Boolean(e && e.parameter && (e.parameter.onlyActive === "1" || e.parameter.onlyActive === "true"));
    const tData = ticketSheet.getDataRange().getValues();
    const tickets = [];

    if (tData.length > 1) {
      for (let i = 1; i < tData.length; i++) {
        const row = tData[i];
        if (!row[0]) continue; // 跳過空單號
        const isArch = Boolean(row[9] === true || row[9] === "TRUE" || row[9] === "true");
        if (onlyActive && isArch) continue;

        let attachments = [];
        if (row[11]) {
          try {
            attachments = typeof row[11] === 'string' && row[11].startsWith('[') ? JSON.parse(row[11]) : [row[11]];
          } catch(ex) {
            if (typeof row[11] === 'string' && row[11].startsWith('data:image')) attachments = [row[11]];
          }
        }

        let logs = [];
        if (row[14]) {
          try {
            logs = typeof row[14] === 'string' && row[14].startsWith('[') ? JSON.parse(row[14]) : [];
          } catch(ex) {
            logs = [];
          }
        }

        const detailsStr = String(row[10] || "");
        const firstLineIssue = detailsStr.trim() ? detailsStr.trim().split('\n')[0].trim() : "";

        tickets.push({
          id: String(row[0]),
          reportTime: row[1] ? formatDateOnly(row[1]) : "",
          customer: String(row[2] || ""),
          model: String(row[3] || ""),
          issue: (row[13] !== undefined && String(row[13]).trim() !== "") ? String(row[13]) : firstLineIssue,
          engineer: String(row[4] || "未指派"),
          slaDays: Number(row[5]) || 5,
          status: String(row[6] || "未執行"),
          completedDate: row[7] ? formatDateOnly(row[7]) : "",
          quoteState: String(row[8] || ""),
          isArchived: Boolean(row[9] === true || row[9] === "TRUE" || row[9] === "true"),
          details: detailsStr,
          attachments: attachments,
          logs: logs,
          repairNote: String(row[15] || ""),
          serialNumber: String(row[16] || "")
        });
      }
    }

    return respondJSON({
      status: "success",
      tickets: tickets,
      engineers: engineers,
      engineerAccounts: auth.role === "admin" ? engineerAccounts : {}
    });
  } catch (err) {
    return respondJSON({ status: "error", message: err.toString() });
  }
}

/**
 * POST 請求處理器：批量同步 tickets 與 engineers
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    let body = {};
    if (e && e.postData && e.postData.contents) {
      try {
        body = JSON.parse(e.postData.contents);
      } catch (ex) {
        body = {};
      }
    } else if (e && e.parameter && e.parameter.payload) {
      try {
        body = JSON.parse(e.parameter.payload);
      } catch (ex) {
        body = {};
      }
    }

    // 0. LINE Webhook 訊息處理 (來自 LINE Bot 的自動進件事件，必須在權限驗證之前執行)
    if (body.events && Array.isArray(body.events)) {
      if (body.events.length === 0) {
        // LINE Verify 按鈕測試事件：0.1 秒極速回覆 200 OK，防止 LINE 控制台逾時 (Timeout)
        return respondJSON({ status: "success", message: "LINE Verify Success" });
      }
      const { ss, ticketSheet, sysSheet } = getDbSheets();
      handleLineEvents(body.events, ticketSheet, sysSheet, ss);
      return respondJSON({ status: "success", message: "LINE Webhook processed" });
    }

    const { ss, ticketSheet, sysSheet } = getDbSheets();

    // 0.4 主看板管理者登入驗證 (密碼僅存於 GAS 後端，簽發 SHA-256 Token)
    if (body.action === "adminLogin") {
      const inputPwd = String(body.password || "").trim();
      if (inputPwd !== ADMIN_LOGIN_PASSWORD) {
        return respondJSON({ status: "unauthorized", code: "WRONG_PASSWORD", message: "管理者密碼錯誤，請重新輸入。" });
      }
      const { adminTokenVersion } = getSystemAuthState(sysSheet);
      return respondJSON({
        status: "success",
        role: "admin",
        token: makeAdminToken(adminTokenVersion),
        tokenVersion: adminTokenVersion
      });
    }

    // 0.5 工程師登入驗證 (記錄最後登入時間並簽發專屬 SHA-256 Token)
    if (body.action === "engineerLogin" && body.engineer) {
      const targetEng = String(body.engineer).trim();
      const inputPwd = String(body.password || "").trim();
      const sysData = sysSheet.getDataRange().getValues();
      let accRowIndex = -1;
      let accounts = {};
      for (let i = 1; i < sysData.length; i++) {
        if (sysData[i][0] === "engineer_accounts") {
          accRowIndex = i + 1;
          try { accounts = JSON.parse(sysData[i][1] || "{}"); } catch (ex) { accounts = {}; }
          break;
        }
      }
      const acc = accounts[targetEng] || { password: "1234", active: true, tokenVersion: 1, lastLogin: "" };
      if (acc.active === false) {
        return respondJSON({ status: "error", code: "ACCOUNT_DISABLED", message: "此帳號已被管理者停用，請聯絡主管。" });
      }
      const expectedPwd = String(acc.password || "1234").trim();
      if (inputPwd !== expectedPwd) {
        return respondJSON({ status: "error", code: "WRONG_PASSWORD", message: "密碼不正確，請重新輸入。" });
      }
      acc.lastLogin = formatDate(new Date());
      if (!acc.tokenVersion) acc.tokenVersion = 1;
      accounts[targetEng] = acc;
      const accJson = JSON.stringify(accounts);
      if (accRowIndex > 0) {
        sysSheet.getRange(accRowIndex, 2).setValue(accJson);
      } else {
        sysSheet.appendRow(["engineer_accounts", accJson]);
      }
      return respondJSON({
        status: "success",
        role: "engineer",
        engineer: targetEng,
        token: makeEngineerToken(targetEng, expectedPwd, acc.tokenVersion),
        tokenVersion: acc.tokenVersion,
        lastLogin: acc.lastLogin,
        defaultWarehouse: acc.defaultWarehouse || ""
      });
    }

    // 0.55 客戶端公開自助報修提交（免登入，直接寫入待指派區；LINE 推播預設暫緩關閉）
    if (body.action === "publicSubmitRepair") {
      if (body.website && String(body.website).trim() !== "") {
        return respondJSON({ status: "error", message: "驗證失敗" });
      }
      const customer = String(body.customer || "").trim();
      const taxId = String(body.taxId || "").trim();
      const contactName = String(body.contactName || "").trim();
      const phone = String(body.phone || "").trim();
      const address = String(body.address || "").trim();
      const serialNumber = String(body.serialNumber || "").trim();
      const model = String(body.model || "").trim() || inferModelFromSerialPrefix(serialNumber).model || "未填寫";
      const issue = String(body.issue || "").trim();
      const note = String(body.note || "").trim();
      const viaQr = Boolean(body.viaQr);
      if (!customer || !contactName || !phone || !issue) {
        return respondJSON({ status: "error", message: "請填寫必填欄位（客戶名稱、聯絡人、聯絡電話、故障問題）" });
      }

      // 上傳選填現場故障照片（最多 5 張）
      const uploadedUrls = [];
      if (Array.isArray(body.photos)) {
        const maxPhotos = Math.min(5, body.photos.length);
        for (let i = 0; i < maxPhotos; i++) {
          const ph = body.photos[i];
          if (ph && ph.data && String(ph.data).indexOf("data:image/") === 0) {
            const up = saveImageToDrive(ph.data, ph.fileName || ("public_repair_" + new Date().getTime() + "_" + (i + 1) + ".jpg"));
            if (up && up.status === "success" && up.url) uploadedUrls.push(up.url);
          }
        }
      }

      // 產生 100% 不重複之 5 碼單號 T-XXXXX
      const existingIds = new Set();
      const curLastRow = ticketSheet.getLastRow();
      if (curLastRow > 1) {
        const idCol = ticketSheet.getRange(2, 1, curLastRow - 1, 1).getValues();
        for (let r = 0; r < idCol.length; r++) {
          const v = String(idCol[r][0] || "").trim();
          if (v) existingIds.add(v);
        }
      }
      let randomId = "";
      let guard = 0;
      do {
        randomId = "T-" + Math.floor(10000 + Math.random() * 90000);
        guard++;
      } while (existingIds.has(randomId) && guard < 50);
      if (existingIds.has(randomId)) randomId = "T-" + String(new Date().getTime()).slice(-6);

      const todayStr = formatDateOnly(new Date());
      const nowFull = formatDate(new Date());
      const detailLines = [
        viaQr ? "【客戶掃碼自助報修】" : "【客戶線上自助報修】",
        "1.客戶名稱/經銷：" + customer,
        taxId ? ("2.統編：" + taxId) : "",
        "3.聯絡人：" + contactName,
        "4.聯絡電話：" + phone,
        address ? ("5.地址：" + address) : "",
        "6.機型：" + model,
        serialNumber ? ("7.機號/序號：" + serialNumber) : "",
        "8.故障問題：" + issue,
        note ? ("9.備註：" + note) : ""
      ].filter(Boolean).join("\n");

      const initLogs = [{
        time: nowFull,
        action: "案件成立",
        detail: (viaQr ? "【客戶掃碼自助報修】" : "【客戶線上自助報修】") + "由 " + contactName + " (" + phone + ") 線上送出",
        actor: "線上報修表單"
      }];

      ticketSheet.appendRow([
        randomId,
        todayStr,
        customer,
        model,
        "未指派",
        5,
        "未執行",
        "",
        "",
        false,
        detailLines,
        JSON.stringify(uploadedUrls),
        nowFull,
        issue,
        JSON.stringify(initLogs),
        "",
        serialNumber
      ]);

      // 推播開關預留（預設關閉，待日後決定負責人後於系統設定開啟 PUBLIC_REPORT_PUSH_ENABLED = 1 即可自動啟用）
      try {
        const pushEnabled = String(getSystemSetting(sysSheet, "PUBLIC_REPORT_PUSH_ENABLED") || "").trim() === "1";
        if (pushEnabled) {
          const notifyTargetId = getLockedEngineerGroupId(sysSheet);
          if (notifyTargetId) {
            const msg = `🔔 【客戶線上自助報修】\n📋 單號：${randomId}\n👤 客戶：${customer}\n📞 聯絡：${contactName} ${phone}\n🖥️ 機型：${model}${serialNumber ? ("\n🔢 序號：" + serialNumber) : ""}\n🔧 問題：${issue}\n\n已自動進入系統「待指派」區！`;
            pushLineMessage(notifyTargetId, msg);
          }
        }
      } catch (pushErr) {}

      return respondJSON({
        status: "success",
        ticketId: randomId,
        reportTime: todayStr,
        photoCount: uploadedUrls.length,
        message: "報修已成功受理！"
      });
    }

    // 0.55 全域後端權限驗證守門員（所有寫入與上傳操作皆須通過驗證）
    const auth = verifyAuthToken(body.token, sysSheet);
    if (!auth.ok) {
      return respondJSON({ status: "unauthorized", message: "未授權操作，請先登入系統" });
    }
    if (auth.role === "engineer" && body.action !== "uploadImage" && body.action !== "updateSingleTicket") {
      return respondJSON({ status: "forbidden", message: "此操作僅限管理者權限" });
    }

    if (body.action === "uploadImage" && body.image) {
      const res = saveImageToDrive(body.image, body.fileName);
      return respondJSON(res);
    }

    // 0.6 單筆單據精準更新 (高併發防卡頓、100% 防多人互相覆蓋)
    if (body.action === "updateSingleTicket" && body.ticket && body.ticket.id) {
      const t = body.ticket;
      const targetId = String(t.id).trim();
      const lastRow = ticketSheet.getLastRow();
      let matchedRow = -1;
      if (lastRow > 1) {
        const ids = ticketSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = 0; i < ids.length; i++) {
          if (String(ids[i][0] || "").trim() === targetId) {
            matchedRow = i + 2;
            break;
          }
        }
      }
      const stVal = String(t.status || "未執行").trim();
      let compDateVal = String(t.completedDate || "").trim();
      if (stVal === "完修" || stVal === "取消叫修") {
        if (!compDateVal) compDateVal = formatDateOnly(new Date());
      } else {
        compDateVal = "";
      }
      const rowData = [
        targetId,
        t.reportTime || "",
        t.customer || "",
        t.model || "",
        t.engineer || "未指派",
        t.slaDays || 5,
        stVal,
        compDateVal,
        t.quoteState || "",
        t.isArchived ? true : false,
        t.details || "",
        JSON.stringify(t.attachments || []),
        formatDate(new Date()),
        t.issue || "",
        JSON.stringify(t.logs || []),
        t.repairNote || "",
        t.serialNumber || ""
      ];
      if (matchedRow > 0) {
        ticketSheet.getRange(matchedRow, 1, 1, 17).setValues([rowData]);
      } else {
        ticketSheet.appendRow(rowData);
      }
      return respondJSON({ status: "success", mode: "single", id: targetId, message: "單筆單據精準更新成功" });
    }

    // 0.7 庫存管理：全量初始化 / 批次盤點同步 (saveInventoryAll，支援連同歷史進出貨單與異動紀錄一次寫入)
    if (body.action === "saveInventoryAll" && Array.isArray(body.inventory)) {
      const { invSheet, logSheet, orderSheet, inOrderSheet, catalogSheet } = getInventorySheets(ss);
      const lastRow = invSheet.getLastRow();
      if (lastRow > 1) {
        invSheet.getRange(2, 1, lastRow - 1, 14).clearContent();
      }
      const nowStr = formatDate(new Date());
      const rows = body.inventory.slice().sort((a, b) => {
        const whRank = (w) => w === "南區倉" ? 0 : (w === "中區倉" ? 1 : (w === "北區倉" ? 2 : 3));
        const wd = whRank(String(a.warehouse || "南區倉")) - whRank(String(b.warehouse || "南區倉"));
        if (wd !== 0) return wd;
        return String(a.code || "").trim().localeCompare(String(b.code || "").trim(), "en", { numeric: true, sensitivity: "base" });
      }).map(p => [
        String(p.id || ""),
        String(p.code || ""),
        String(p.name || ""),
        String(p.category || "其它零件"),
        String(p.warehouse || "南區倉"),
        String(p.location || ""),
        Number(p.quantity) || 0,
        Number(p.min_stock) || 0,
        String(p.measure || "件"),
        Number(p.price_in) || 0,
        Number(p.price_out) || 0,
        String(p.barcode || ""),
        String(p.image_url || ""),
        p.updated_at || nowStr
      ]);
      if (rows.length > 0) {
        invSheet.getRange(2, 1, rows.length, 14).setValues(rows);
      }

      if (body.replaceHistory) {
        if (Array.isArray(body.inventoryOrders)) {
          const oLast = orderSheet.getLastRow();
          if (oLast > 1) orderSheet.getRange(2, 1, oLast - 1, 8).clearContent();
          const ordRows = body.inventoryOrders.slice().reverse().map(o => [
            String(o.orderId || ""),
            String(o.shipDate || ""),
            String(o.customer || ""),
            String(o.operator || ""),
            String(o.ticketId || ""),
            String(o.note || ""),
            JSON.stringify(o.items || []),
            o.updatedAt || nowStr
          ]);
          if (ordRows.length > 0) {
            orderSheet.getRange(2, 1, ordRows.length, 8).setValues(ordRows);
          }
        }
        if (Array.isArray(body.inventoryInOrders)) {
          const ioLast = inOrderSheet.getLastRow();
          if (ioLast > 1) inOrderSheet.getRange(2, 1, ioLast - 1, 7).clearContent();
          const inRows = body.inventoryInOrders.slice().reverse().map(o => [
            String(o.orderId || ""),
            String(o.inDate || ""),
            String(o.supplier || ""),
            String(o.operator || ""),
            String(o.note || ""),
            JSON.stringify(o.items || []),
            o.updatedAt || nowStr
          ]);
          if (inRows.length > 0) {
            inOrderSheet.getRange(2, 1, inRows.length, 7).setValues(inRows);
          }
        }
        if (Array.isArray(body.inventoryLogs)) {
          const lLast = logSheet.getLastRow();
          if (lLast > 1) logSheet.getRange(2, 1, lLast - 1, 11).clearContent();
          const histRows = body.inventoryLogs.slice().reverse().map(l => [
            l.time || nowStr,
            String(l.type || ""),
            String(l.warehouse || "南區倉"),
            String(l.code || ""),
            String(l.name || ""),
            Number(l.delta) || 0,
            Number(l.afterQty) || 0,
            String(l.ticketId || ""),
            String(l.operator || ""),
            String(l.note || ""),
            String(l.customer || l.supplier || "")
          ]);
          if (histRows.length > 0) {
            logSheet.getRange(2, 1, histRows.length, 11).setValues(histRows);
          }
        }
      }
      if (Array.isArray(body.logsToAppend) && body.logsToAppend.length > 0) {
        const logRows = body.logsToAppend.map(l => [
          l.time || nowStr,
          String(l.type || "盤點"),
          String(l.warehouse || "南區倉"),
          String(l.code || ""),
          String(l.name || ""),
          Number(l.delta) || 0,
          Number(l.afterQty) || 0,
          String(l.ticketId || ""),
          String(l.operator || ""),
          String(l.note || ""),
          String(l.customer || "")
        ]);
        logSheet.getRange(logSheet.getLastRow() + 1, 1, logRows.length, 11).setValues(logRows);
      }
      return respondJSON({ status: "success", count: rows.length, message: "庫存全量同步成功" });
    }

    // 0.8 庫存管理：單筆原子新增 / 更新 / 進出貨 (inventoryUpsert)
    if (body.action === "inventoryUpsert" && body.item && body.item.id) {
      const { invSheet, logSheet } = getInventorySheets(ss);
      const p = body.item;
      const targetId = String(p.id).trim();
      const lastRow = invSheet.getLastRow();
      let matchedRow = -1;
      if (lastRow > 1) {
        const ids = invSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = 0; i < ids.length; i++) {
          if (String(ids[i][0] || "").trim() === targetId) {
            matchedRow = i + 2;
            break;
          }
        }
      }
      const nowStr = formatDate(new Date());
      const rowData = [
        targetId,
        String(p.code || ""),
        String(p.name || ""),
        String(p.category || "其它零件"),
        String(p.warehouse || "南區倉"),
        String(p.location || ""),
        Number(p.quantity) || 0,
        Number(p.min_stock) || 0,
        String(p.measure || "件"),
        Number(p.price_in) || 0,
        Number(p.price_out) || 0,
        String(p.barcode || ""),
        String(p.image_url || ""),
        nowStr
      ];
      if (matchedRow > 0) {
        invSheet.getRange(matchedRow, 1, 1, 14).setValues([rowData]);
      } else {
        invSheet.appendRow(rowData);
        // 新進料號自動依「倉庫分區 → 料號編碼」自然排序歸位
        try {
          const totalRows = invSheet.getLastRow();
          if (totalRows > 2) {
            const allRows = invSheet.getRange(2, 1, totalRows - 1, 14).getValues();
            const whRank = (w) => w === "南區倉" ? 0 : (w === "中區倉" ? 1 : (w === "北區倉" ? 2 : 3));
            allRows.sort((a, b) => {
              const wd = whRank(String(a[4] || "南區倉")) - whRank(String(b[4] || "南區倉"));
              if (wd !== 0) return wd;
              return String(a[1] || "").trim().localeCompare(String(b[1] || "").trim(), "en", { numeric: true, sensitivity: "base" });
            });
            invSheet.getRange(2, 1, allRows.length, 14).setValues(allRows);
          }
        } catch (sortErr) {}
      }
      if (body.log) {
        const l = body.log;
        logSheet.appendRow([
          l.time || nowStr,
          String(l.type || ""),
          String(l.warehouse || p.warehouse || "南區倉"),
          String(l.code || p.code || ""),
          String(l.name || p.name || ""),
          Number(l.delta) || 0,
          Number(l.afterQty !== undefined ? l.afterQty : p.quantity) || 0,
          String(l.ticketId || ""),
          String(l.operator || ""),
          String(l.note || ""),
          String(l.customer || "")
        ]);
      }
      return respondJSON({ status: "success", id: targetId, message: "單筆庫存更新成功" });
    }

    // 0.9 庫存管理：單筆刪除 (inventoryDelete)
    if (body.action === "inventoryDelete" && body.id) {
      const { invSheet, logSheet } = getInventorySheets(ss);
      const targetId = String(body.id).trim();
      const lastRow = invSheet.getLastRow();
      if (lastRow > 1) {
        const ids = invSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = ids.length - 1; i >= 0; i--) {
          if (String(ids[i][0] || "").trim() === targetId) {
            invSheet.deleteRow(i + 2);
            break;
          }
        }
      }
      if (body.log) {
        const l = body.log;
        logSheet.appendRow([
          l.time || formatDate(new Date()),
          "刪除",
          String(l.warehouse || "南區倉"),
          String(l.code || ""),
          String(l.name || ""),
          Number(l.delta) || 0,
          0,
          "",
          String(l.operator || "管理者"),
          String(l.note || "刪除商品"),
          ""
        ]);
      }
      return respondJSON({ status: "success", id: targetId, message: "庫存品項已刪除" });
    }

    // 0.935 藥片管理：單筆客戶精準新增／更新 (upsertTabletClient，多人操作不互蓋)
    if (body.action === "upsertTabletClient" && body.client && body.client.id) {
      const { tabletSheet } = getTabletClientsSheet(ss);
      const c = body.client;
      const targetId = String(c.id).trim();
      const lastRow = tabletSheet.getLastRow();
      let matchedRow = -1;
      if (lastRow > 1) {
        const ids = tabletSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = 0; i < ids.length; i++) {
          if (String(ids[i][0] || "").trim() === targetId) {
            matchedRow = i + 2;
            break;
          }
        }
      }
      const addr = c.address || {};
      const rowData = [
        targetId,
        String(c.clientName || "").trim(),
        String(c.taxId || "").trim(),
        String(c.contactName || "").trim(),
        String(c.contactPhone || "").trim(),
        String(addr.city || "").trim(),
        String(addr.district || "").trim(),
        String(addr.detail || "").trim(),
        JSON.stringify(Array.isArray(c.machines) ? c.machines : []),
        Number(c.lastUpdate) || Date.now()
      ];
      if (matchedRow > 0) {
        tabletSheet.getRange(matchedRow, 1, 1, 10).setValues([rowData]);
      } else {
        tabletSheet.appendRow(rowData);
      }
      return respondJSON({ status: "success", id: targetId, message: "藥片客戶資料已同步" });
    }

    // 0.936 藥片管理：刪除單筆客戶 (deleteTabletClient)
    if (body.action === "deleteTabletClient" && body.id) {
      const { tabletSheet } = getTabletClientsSheet(ss);
      const targetId = String(body.id).trim();
      const lastRow = tabletSheet.getLastRow();
      if (lastRow > 1) {
        const ids = tabletSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = ids.length - 1; i >= 0; i--) {
          if (String(ids[i][0] || "").trim() === targetId) {
            tabletSheet.deleteRow(i + 2);
            break;
          }
        }
      }
      return respondJSON({ status: "success", id: targetId, message: "已刪除藥片客戶資料" });
    }

    // 0.938 報價單歷史庫：單筆精準新增／更新 (upsertQuoteHistory)
    if (body.action === "upsertQuoteHistory" && body.quote && body.quote.id) {
      const { quoteSheet } = getQuoteHistorySheet(ss);
      const q = body.quote;
      const targetId = String(q.id).trim();
      const lastRow = quoteSheet.getLastRow();
      let matchedRow = -1;
      if (lastRow > 1) {
        const ids = quoteSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = 0; i < ids.length; i++) {
          if (String(ids[i][0] || "").trim() === targetId) {
            matchedRow = i + 2;
            break;
          }
        }
      }
      const nowStr = formatDate(new Date());
      const rowData = [
        targetId,
        String(q.quoteDate || "").trim(),
        String(q.customerName || "").trim(),
        String(q.equipmentName || "").trim(),
        String(q.serialNumber || "").trim(),
        String(q.ticketId || "").trim(),
        String(q.handlerName || "").trim(),
        Number(q.grandTotal) || 0,
        String(q.saveStatus || "草稿").trim(),
        String(q.itemSummary || "").trim(),
        JSON.stringify(q.form || {}),
        String(q.updatedAt || nowStr)
      ];
      if (matchedRow > 0) {
        quoteSheet.getRange(matchedRow, 1, 1, 12).setValues([rowData]);
      } else {
        quoteSheet.appendRow(rowData);
      }
      return respondJSON({ status: "success", id: targetId, updatedAt: rowData[11], message: "報價單已儲存至歷史庫" });
    }

    // 0.939 報價單歷史庫：刪除單筆報價紀錄 (deleteQuoteHistory)
    if (body.action === "deleteQuoteHistory" && body.id) {
      const { quoteSheet } = getQuoteHistorySheet(ss);
      const targetId = String(body.id).trim();
      const lastRow = quoteSheet.getLastRow();
      if (lastRow > 1) {
        const ids = quoteSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = ids.length - 1; i >= 0; i--) {
          if (String(ids[i][0] || "").trim() === targetId) {
            quoteSheet.deleteRow(i + 2);
            break;
          }
        }
      }
      return respondJSON({ status: "success", id: targetId, message: "已從報價單歷史庫刪除" });
    }

    // 0.94 客戶群組進度查詢：儲存自動歸屬關鍵字規則 (saveCustomerGroupRules)
    if (body.action === "saveCustomerGroupRules" && Array.isArray(body.rules)) {
      const cleaned = body.rules.map(r => {
        const gid = String(r.groupId || "").trim();
        const gname = String(r.groupName || "").trim();
        const kws = Array.isArray(r.keywords)
          ? r.keywords.map(k => String(k || "").trim()).filter(Boolean)
          : String(r.keywords || "").split(/[,，、\n]+/).map(k => k.trim()).filter(Boolean);
        return {
          groupId: gid,
          groupName: gname,
          keywords: kws,
          enabled: r.enabled !== false
        };
      }).filter(r => r.groupId || r.groupName);
      saveSystemSetting(sysSheet, "CUSTOMER_GROUP_RULES", JSON.stringify(cleaned));
      return respondJSON({ status: "success", rules: getCustomerGroupRules(sysSheet), message: "客戶群組自動歸屬規則已儲存" });
    }

    // 0.945 電子工單簽核：儲存主管電子簽名章 (saveSupervisorStamp)
    if (body.action === "saveSupervisorStamp" && body.stamp) {
      const payload = {
        name: String(body.stamp.name || "").trim(),
        sigDataUrl: String(body.stamp.sigDataUrl || ""),
        updatedAt: formatDate(new Date())
      };
      saveSystemSetting(sysSheet, "EWO_SUPERVISOR_STAMP", JSON.stringify(payload));
      return respondJSON({ status: "success", stamp: payload, message: "主管電子簽名章已儲存至雲端" });
    }

    // 0.946 設備序號主檔：新增／修改／轉移客戶（原 QR 碼貼紙免重印）
    if (body.action === "upsertEquipmentItem" && body.item && body.item.serialNumber) {
      const { eqSheet } = getEquipmentSheet(ss);
      const it = body.item;
      const sn = String(it.serialNumber || "").trim();
      const origSn = String(body.originalSerialNumber || sn).trim();
      const nowStr = formatDate(new Date());
      const rowData = [
        sn,
        String(it.customer || "").trim(),
        String(it.taxId || "").trim(),
        String(it.contactName || "").trim(),
        String(it.phone || "").trim(),
        String(it.address || "").trim(),
        String(it.brand || "").trim(),
        String(it.model || "").trim(),
        String(it.note || "").trim(),
        nowStr
      ];
      const lastRow = eqSheet.getLastRow();
      let matchedRow = -1;
      if (lastRow > 1) {
        const sns = eqSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = 0; i < sns.length; i++) {
          const cur = String(sns[i][0] || "").trim().toUpperCase();
          if (cur === origSn.toUpperCase() || cur === sn.toUpperCase()) {
            matchedRow = i + 2;
            break;
          }
        }
      }
      if (matchedRow > 0) {
        eqSheet.getRange(matchedRow, 1, 1, 10).setValues([rowData]);
      } else {
        eqSheet.appendRow(rowData);
      }
      return respondJSON({
        status: "success",
        item: {
          serialNumber: rowData[0], customer: rowData[1], taxId: rowData[2], contactName: rowData[3],
          phone: rowData[4], address: rowData[5], brand: rowData[6], model: rowData[7], note: rowData[8],
          updatedAt: nowStr, qrUrl: buildEquipmentQrUrl(sn)
        },
        message: "設備序號資料已儲存（原 QR 碼貼紙即時生效）"
      });
    }

    // 0.947 設備序號主檔：刪除單筆設備
    if (body.action === "deleteEquipmentItem" && body.serialNumber) {
      const { eqSheet } = getEquipmentSheet(ss);
      const targetSn = String(body.serialNumber || "").trim().toUpperCase();
      const lastRow = eqSheet.getLastRow();
      if (lastRow > 1) {
        const sns = eqSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = sns.length - 1; i >= 0; i--) {
          if (String(sns[i][0] || "").trim().toUpperCase() === targetSn) {
            eqSheet.deleteRow(i + 2);
            break;
          }
        }
      }
      return respondJSON({ status: "success", message: "設備序號紀錄已刪除" });
    }

    // 0.937 藥片管理：全量匯入／還原藥片客戶資料 (saveTabletClientsAll)
    if (body.action === "saveTabletClientsAll" && Array.isArray(body.clients)) {
      const { tabletSheet } = getTabletClientsSheet(ss);
      const lastRow = tabletSheet.getLastRow();
      if (lastRow > 1) {
        tabletSheet.getRange(2, 1, lastRow - 1, 10).clearContent();
      }
      const rows = body.clients.filter(c => c && c.id).map(c => {
        const addr = c.address || {};
        return [
          String(c.id).trim(),
          String(c.clientName || "").trim(),
          String(c.taxId || "").trim(),
          String(c.contactName || "").trim(),
          String(c.contactPhone || "").trim(),
          String(addr.city || "").trim(),
          String(addr.district || "").trim(),
          String(addr.detail || "").trim(),
          JSON.stringify(Array.isArray(c.machines) ? c.machines : []),
          Number(c.lastUpdate) || Date.now()
        ];
      });
      if (rows.length > 0) {
        tabletSheet.getRange(2, 1, rows.length, 10).setValues(rows);
      }
      return respondJSON({ status: "success", count: rows.length, message: "藥片客戶全量同步成功" });
    }

    // 0.94 庫存管理：儲存標準零件料號目錄 (saveInventoryCatalog，723 筆 RA-P- 蒸烤箱目錄，不污染各區常備庫存)
    if (body.action === "saveInventoryCatalog" && Array.isArray(body.catalog)) {
      const { catalogSheet } = getInventorySheets(ss);
      const lastRow = catalogSheet.getLastRow();
      if (lastRow > 1) {
        catalogSheet.getRange(2, 1, lastRow - 1, 5).clearContent();
      }
      const rows = body.catalog.map(c => [
        String(c.code || "").trim(),
        String(c.name || "").trim(),
        String(c.category || "其它零件").trim(),
        String(c.measure || "件").trim(),
        String(c.replaceCode || "").trim()
      ]).filter(r => r[0]);
      if (rows.length > 0) {
        catalogSheet.getRange(2, 1, rows.length, 5).setValues(rows);
      }
      return respondJSON({ status: "success", count: rows.length, message: "標準料號目錄同步成功" });
    }

    // 0.95 庫存管理：多品項出貨單新增或修改（同步更新或自動建倉受影響零件 + 寫入出貨單 + 寫入異動紀錄）
    if (body.action === "saveInventoryOrder" && body.order && body.order.orderId) {
      const { invSheet, logSheet, orderSheet } = getInventorySheets(ss);
      const nowStr = formatDate(new Date());

      // 1. 更新受影響之零件庫存列（若為某區首次使用的新料號則自動新增至主檔）
      if (Array.isArray(body.updatedItems) && body.updatedItems.length > 0) {
        const lastRow = invSheet.getLastRow();
        const idToRow = {};
        if (lastRow > 1) {
          const ids = invSheet.getRange(2, 1, lastRow - 1, 1).getValues();
          for (let i = 0; i < ids.length; i++) {
            const k = String(ids[i][0] || "").trim();
            if (k) idToRow[k] = i + 2;
          }
        }
        let hasNewInvRow = false;
        body.updatedItems.forEach(p => {
          const tid = String(p.id || "").trim();
          const rIdx = idToRow[tid];
          if (rIdx) {
            invSheet.getRange(rIdx, 7).setValue(Number(p.quantity) || 0);
            invSheet.getRange(rIdx, 14).setValue(nowStr);
          } else if (tid && p.code) {
            invSheet.appendRow([
              tid, String(p.code || ""), String(p.name || ""), String(p.category || "Rational 蒸烤箱"),
              String(p.warehouse || body.order.warehouse || "南區倉"), String(p.location || ""),
              Number(p.quantity) || 0, Number(p.min_stock) || 1, String(p.measure || "件"),
              Number(p.price_in) || 0, Number(p.price_out) || 0, String(p.barcode || ""),
              String(p.image_url || ""), nowStr
            ]);
            hasNewInvRow = true;
          }
        });
        if (hasNewInvRow) {
          try {
            const totalRows = invSheet.getLastRow();
            if (totalRows > 2) {
              const allRows = invSheet.getRange(2, 1, totalRows - 1, 14).getValues();
              const whRank = (w) => w === "南區倉" ? 0 : (w === "中區倉" ? 1 : (w === "北區倉" ? 2 : 3));
              allRows.sort((a, b) => {
                const wd = whRank(String(a[4] || "南區倉")) - whRank(String(b[4] || "南區倉"));
                if (wd !== 0) return wd;
                return String(a[1] || "").trim().localeCompare(String(b[1] || "").trim(), "en", { numeric: true, sensitivity: "base" });
              });
              invSheet.getRange(2, 1, allRows.length, 14).setValues(allRows);
            }
          } catch (sortErr) {}
        }
      }

      // 2. 新增或覆寫「庫存出貨單」（含第 9 欄倉庫分區）
      const o = body.order;
      const targetOrderId = String(o.orderId).trim();
      const oLastRow = orderSheet.getLastRow();
      let matchedOrderRow = -1;
      if (oLastRow > 1) {
        const oIds = orderSheet.getRange(2, 1, oLastRow - 1, 1).getValues();
        for (let i = 0; i < oIds.length; i++) {
          if (String(oIds[i][0] || "").trim() === targetOrderId) {
            matchedOrderRow = i + 2;
            break;
          }
        }
      }
      const orderRow = [
        targetOrderId,
        String(o.shipDate || ""),
        String(o.customer || ""),
        String(o.operator || ""),
        String(o.ticketId || ""),
        String(o.note || ""),
        JSON.stringify(o.items || []),
        nowStr,
        String(o.warehouse || "南區倉")
      ];
      if (matchedOrderRow > 0) {
        orderSheet.getRange(matchedOrderRow, 1, 1, 9).setValues([orderRow]);
      } else {
        orderSheet.appendRow(orderRow);
      }

      // 3. 寫入異動紀錄 (含出貨店家第 11 欄)
      if (Array.isArray(body.logsToAppend) && body.logsToAppend.length > 0) {
        const logRows = body.logsToAppend.map(l => [
          l.time || nowStr,
          String(l.type || "出貨"),
          String(l.warehouse || "南區倉"),
          String(l.code || ""),
          String(l.name || ""),
          Number(l.delta) || 0,
          Number(l.afterQty) || 0,
          String(l.ticketId || ""),
          String(l.operator || ""),
          String(l.note || ""),
          String(l.customer || "")
        ]);
        logSheet.getRange(logSheet.getLastRow() + 1, 1, logRows.length, 11).setValues(logRows);
      }
      return respondJSON({ status: "success", orderId: targetOrderId, message: "出貨單儲存並同步庫存成功" });
    }

    // 0.96 庫存管理：刪除出貨單並退回庫存 (deleteInventoryOrder)
    if (body.action === "deleteInventoryOrder" && body.orderId) {
      const { invSheet, logSheet, orderSheet } = getInventorySheets(ss);
      const nowStr = formatDate(new Date());
      if (Array.isArray(body.updatedItems) && body.updatedItems.length > 0) {
        const lastRow = invSheet.getLastRow();
        const idToRow = {};
        if (lastRow > 1) {
          const ids = invSheet.getRange(2, 1, lastRow - 1, 1).getValues();
          for (let i = 0; i < ids.length; i++) {
            const k = String(ids[i][0] || "").trim();
            if (k) idToRow[k] = i + 2;
          }
        }
        body.updatedItems.forEach(p => {
          const rIdx = idToRow[String(p.id || "").trim()];
          if (rIdx) {
            invSheet.getRange(rIdx, 7).setValue(Number(p.quantity) || 0);
            invSheet.getRange(rIdx, 14).setValue(nowStr);
          }
        });
      }
      const oLastRow = orderSheet.getLastRow();
      if (oLastRow > 1) {
        const oIds = orderSheet.getRange(2, 1, oLastRow - 1, 1).getValues();
        for (let i = oIds.length - 1; i >= 0; i--) {
          if (String(oIds[i][0] || "").trim() === String(body.orderId).trim()) {
            orderSheet.deleteRow(i + 2);
            break;
          }
        }
      }
      if (Array.isArray(body.logsToAppend) && body.logsToAppend.length > 0) {
        const logRows = body.logsToAppend.map(l => [
          l.time || nowStr,
          String(l.type || "出貨退回"),
          String(l.warehouse || "南區倉"),
          String(l.code || ""),
          String(l.name || ""),
          Number(l.delta) || 0,
          Number(l.afterQty) || 0,
          String(l.ticketId || ""),
          String(l.operator || ""),
          String(l.note || ""),
          String(l.customer || "")
        ]);
        logSheet.getRange(logSheet.getLastRow() + 1, 1, logRows.length, 11).setValues(logRows);
      }
      return respondJSON({ status: "success", orderId: body.orderId, message: "出貨單已刪除並退回庫存" });
    }

    // 0.97 庫存管理：多品項進貨單新增或修改（同步更新受影響零件庫存 + 寫入進貨單 + 寫入異動紀錄）
    if (body.action === "saveInventoryInOrder" && body.order && body.order.orderId) {
      const { invSheet, logSheet, inOrderSheet } = getInventorySheets(ss);
      const nowStr = formatDate(new Date());

      if (Array.isArray(body.updatedItems) && body.updatedItems.length > 0) {
        const lastRow = invSheet.getLastRow();
        const idToRow = {};
        if (lastRow > 1) {
          const ids = invSheet.getRange(2, 1, lastRow - 1, 1).getValues();
          for (let i = 0; i < ids.length; i++) {
            const k = String(ids[i][0] || "").trim();
            if (k) idToRow[k] = i + 2;
          }
        }
        let hasNewInvRow = false;
        body.updatedItems.forEach(p => {
          const tid = String(p.id || "").trim();
          const rIdx = idToRow[tid];
          if (rIdx) {
            invSheet.getRange(rIdx, 7).setValue(Number(p.quantity) || 0);
            invSheet.getRange(rIdx, 14).setValue(nowStr);
          } else if (tid && p.code) {
            invSheet.appendRow([
              tid, String(p.code || ""), String(p.name || ""), String(p.category || "Rational 蒸烤箱"),
              String(p.warehouse || body.order.warehouse || "南區倉"), String(p.location || ""),
              Number(p.quantity) || 0, Number(p.min_stock) || 1, String(p.measure || "件"),
              Number(p.price_in) || 0, Number(p.price_out) || 0, String(p.barcode || ""),
              String(p.image_url || ""), nowStr
            ]);
            hasNewInvRow = true;
          }
        });
        if (hasNewInvRow) {
          try {
            const totalRows = invSheet.getLastRow();
            if (totalRows > 2) {
              const allRows = invSheet.getRange(2, 1, totalRows - 1, 14).getValues();
              const whRank = (w) => w === "南區倉" ? 0 : (w === "中區倉" ? 1 : (w === "北區倉" ? 2 : 3));
              allRows.sort((a, b) => {
                const wd = whRank(String(a[4] || "南區倉")) - whRank(String(b[4] || "南區倉"));
                if (wd !== 0) return wd;
                return String(a[1] || "").trim().localeCompare(String(b[1] || "").trim(), "en", { numeric: true, sensitivity: "base" });
              });
              invSheet.getRange(2, 1, allRows.length, 14).setValues(allRows);
            }
          } catch (sortErr) {}
        }
      }

      const o = body.order;
      const targetOrderId = String(o.orderId).trim();
      const oLastRow = inOrderSheet.getLastRow();
      let matchedOrderRow = -1;
      if (oLastRow > 1) {
        const oIds = inOrderSheet.getRange(2, 1, oLastRow - 1, 1).getValues();
        for (let i = 0; i < oIds.length; i++) {
          if (String(oIds[i][0] || "").trim() === targetOrderId) {
            matchedOrderRow = i + 2;
            break;
          }
        }
      }
      const orderRow = [
        targetOrderId,
        String(o.inDate || ""),
        String(o.supplier || ""),
        String(o.operator || ""),
        String(o.note || ""),
        JSON.stringify(o.items || []),
        nowStr,
        String(o.warehouse || "南區倉")
      ];
      if (matchedOrderRow > 0) {
        inOrderSheet.getRange(matchedOrderRow, 1, 1, 8).setValues([orderRow]);
      } else {
        inOrderSheet.appendRow(orderRow);
      }

      if (Array.isArray(body.logsToAppend) && body.logsToAppend.length > 0) {
        const logRows = body.logsToAppend.map(l => [
          l.time || nowStr,
          String(l.type || "進貨"),
          String(l.warehouse || "南區倉"),
          String(l.code || ""),
          String(l.name || ""),
          Number(l.delta) || 0,
          Number(l.afterQty) || 0,
          String(l.ticketId || ""),
          String(l.operator || ""),
          String(l.note || ""),
          String(l.customer || l.supplier || "")
        ]);
        logSheet.getRange(logSheet.getLastRow() + 1, 1, logRows.length, 11).setValues(logRows);
      }
      return respondJSON({ status: "success", orderId: targetOrderId, message: "進貨單儲存並同步庫存成功" });
    }

    // 0.98 庫存管理：刪除進貨單並扣回庫存 (deleteInventoryInOrder)
    if (body.action === "deleteInventoryInOrder" && body.orderId) {
      const { invSheet, logSheet, inOrderSheet } = getInventorySheets(ss);
      const nowStr = formatDate(new Date());
      if (Array.isArray(body.updatedItems) && body.updatedItems.length > 0) {
        const lastRow = invSheet.getLastRow();
        const idToRow = {};
        if (lastRow > 1) {
          const ids = invSheet.getRange(2, 1, lastRow - 1, 1).getValues();
          for (let i = 0; i < ids.length; i++) {
            const k = String(ids[i][0] || "").trim();
            if (k) idToRow[k] = i + 2;
          }
        }
        body.updatedItems.forEach(p => {
          const rIdx = idToRow[String(p.id || "").trim()];
          if (rIdx) {
            invSheet.getRange(rIdx, 7).setValue(Number(p.quantity) || 0);
            invSheet.getRange(rIdx, 14).setValue(nowStr);
          }
        });
      }
      const oLastRow = inOrderSheet.getLastRow();
      if (oLastRow > 1) {
        const oIds = inOrderSheet.getRange(2, 1, oLastRow - 1, 1).getValues();
        for (let i = oIds.length - 1; i >= 0; i--) {
          if (String(oIds[i][0] || "").trim() === String(body.orderId).trim()) {
            inOrderSheet.deleteRow(i + 2);
            break;
          }
        }
      }
      if (Array.isArray(body.logsToAppend) && body.logsToAppend.length > 0) {
        const logRows = body.logsToAppend.map(l => [
          l.time || nowStr,
          String(l.type || "進貨扣回"),
          String(l.warehouse || "南區倉"),
          String(l.code || ""),
          String(l.name || ""),
          Number(l.delta) || 0,
          Number(l.afterQty) || 0,
          String(l.ticketId || ""),
          String(l.operator || ""),
          String(l.note || ""),
          String(l.customer || l.supplier || "")
        ]);
        logSheet.getRange(logSheet.getLastRow() + 1, 1, logRows.length, 11).setValues(logRows);
      }
      return respondJSON({ status: "success", orderId: body.orderId, message: "進貨單已刪除並扣回庫存" });
    }

    // 0.99 零件價格冊：全量匯入並依料號排序 (savePriceListAll)
    if (body.action === "savePriceListAll" && Array.isArray(body.priceList)) {
      const { priceSheet } = getPriceListSheet(ss);
      const nowStr = formatDate(new Date());
      const sorted = writeSortedPriceListToSheet(priceSheet, body.priceList, nowStr);
      return respondJSON({ status: "success", count: sorted.length, message: "零件價格冊全量同步並完成料號排序" });
    }

    // 0.991 零件價格冊：單筆新增或修改，並自動依料號編碼排序放回正確位置 (upsertPriceListItem)
    if (body.action === "upsertPriceListItem" && body.item && body.item.code) {
      const { priceSheet } = getPriceListSheet(ss);
      const nowStr = formatDate(new Date());
      const rows = priceSheet.getDataRange().getValues();
      const list = [];
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r[0] && !r[2]) continue;
        list.push({
          id: String(r[0] || ("PL-" + i)),
          brand: String(r[1] || "Rational 蒸烤箱"),
          code: String(r[2] || ""),
          name: String(r[3] || ""),
          price: Number(r[4]) || 0,
          replaceCode: String(r[5] || ""),
          note: String(r[6] || ""),
          updatedAt: r[7] ? formatDate(r[7]) : ""
        });
      }
      const item = body.item;
      const targetId = String(item.id || ("PL-" + Date.now())).trim();
      const cleanItem = {
        id: targetId,
        brand: String(item.brand || "Rational 蒸烤箱").trim(),
        code: String(item.code || "").trim(),
        name: String(item.name || "").trim(),
        price: Number(item.price) || 0,
        replaceCode: String(item.replaceCode || "").trim(),
        note: String(item.note || "").trim(),
        updatedAt: nowStr
      };
      const idx = list.findIndex(x => String(x.id).trim() === targetId);
      if (idx >= 0) {
        list[idx] = cleanItem;
      } else {
        list.push(cleanItem);
      }
      const sorted = writeSortedPriceListToSheet(priceSheet, list, nowStr);
      return respondJSON({ status: "success", id: targetId, count: sorted.length, message: "零件售價已儲存並自動依料號排序" });
    }

    // 0.992 零件價格冊：刪除單筆 (deletePriceListItem)
    if (body.action === "deletePriceListItem" && body.id) {
      const { priceSheet } = getPriceListSheet(ss);
      const targetId = String(body.id).trim();
      const lastRow = priceSheet.getLastRow();
      if (lastRow > 1) {
        const ids = priceSheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = ids.length - 1; i >= 0; i--) {
          if (String(ids[i][0] || "").trim() === targetId) {
            priceSheet.deleteRow(i + 2);
            break;
          }
        }
      }
      return respondJSON({ status: "success", id: targetId, message: "零件售價已刪除" });
    }

    // 1. 更新工程師團隊與帳號設定
    if (body.engineers && Array.isArray(body.engineers) && body.engineers.length > 0) {
      const sysData = sysSheet.getDataRange().getValues();
      let engRowIndex = -1;
      for (let i = 1; i < sysData.length; i++) {
        if (sysData[i][0] === "engineers") {
          engRowIndex = i + 1;
          break;
        }
      }
      const jsonStr = JSON.stringify(body.engineers);
      if (engRowIndex > 0) {
        sysSheet.getRange(engRowIndex, 2).setValue(jsonStr);
      } else {
        sysSheet.appendRow(["engineers", jsonStr]);
      }
    }

    if (body.engineerAccounts && typeof body.engineerAccounts === "object") {
      const sysData = sysSheet.getDataRange().getValues();
      let accRowIndex = -1;
      for (let i = 1; i < sysData.length; i++) {
        if (sysData[i][0] === "engineer_accounts") {
          accRowIndex = i + 1;
          break;
        }
      }
      const accJson = JSON.stringify(body.engineerAccounts);
      if (accRowIndex > 0) {
        sysSheet.getRange(accRowIndex, 2).setValue(accJson);
      } else {
        sysSheet.appendRow(["engineer_accounts", accJson]);
      }
    }

    // 2. 更新單據資料 (穩定覆蓋版，支援 logs 時間軸紀錄與 repairNote 維修備註)
    if (body.tickets && Array.isArray(body.tickets) && body.tickets.length > 0) {
      const lastRow = ticketSheet.getLastRow();
      if (lastRow > 1) {
        ticketSheet.getRange(2, 1, lastRow - 1, 17).clearContent();
      }

      const rowsToAppend = body.tickets.map(t => {
        return [
          t.id,
          t.reportTime || "",
          t.customer || "",
          t.model || "",
          t.engineer || "未指派",
          t.slaDays || 5,
          t.status || "未執行",
          t.completedDate || "",
          t.quoteState || "",
          t.isArchived ? true : false,
          t.details || "",
          JSON.stringify(t.attachments || []),
          formatDate(new Date()),
          t.issue || "",
          JSON.stringify(t.logs || []),
          t.repairNote || "",
          t.serialNumber || ""
        ];
      });

      if (rowsToAppend.length > 0) {
        ticketSheet.getRange(2, 1, rowsToAppend.length, 17).setValues(rowsToAppend);
      }
    }

    return respondJSON({ status: "success", message: "資料同步儲存成功" });
  } catch (err) {
    return respondJSON({ status: "error", message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

/**
 * 取得鎖定的公司內部「工程群組」ID (優先順序：常數設定 > 資料庫鎖定值 > 舊版預設值)
 */
function getLockedEngineerGroupId(sysSheet) {
  if (sysSheet) {
    const personal = getSystemSetting(sysSheet, "LOCKED_NOTIFY_TARGET_ID");
    if (personal && String(personal).trim() !== "") return String(personal).trim();
  }
  if (ENGINEER_GROUP_ID && ENGINEER_GROUP_ID.trim() !== "") {
    return ENGINEER_GROUP_ID.trim();
  }
  if (sysSheet) {
    const locked = getSystemSetting(sysSheet, "LOCKED_ENGINEER_GROUP_ID");
    if (locked && String(locked).trim() !== "") return String(locked).trim();
    const legacy = getSystemSetting(sysSheet, "LINE_GROUP_ID");
    if (legacy && String(legacy).trim() !== "") return String(legacy).trim();
  }
  return "";
}

/**
 * 透過 LINE API 取得群組顯示名稱 (方便工程群組一眼看出是哪個客戶群組報修)
 */
function getLineGroupName(groupId) {
  if (!LINE_CHANNEL_ACCESS_TOKEN || !groupId) return "";
  try {
    const url = "https://api.line.me/v2/bot/group/" + encodeURIComponent(groupId) + "/summary";
    const resp = UrlFetchApp.fetch(url, {
      method: "get",
      headers: { Authorization: "Bearer " + LINE_CHANNEL_ACCESS_TOKEN },
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() === 200) {
      const info = JSON.parse(resp.getContentText() || "{}");
      if (info && info.groupName) return String(info.groupName).trim();
    }
  } catch (e) {}
  return "";
}

/**
 * 處理來自 LINE Bot 的訊息事件（多客戶群組獨立回覆 ＋ 鎖定工程群組同步推播）
 */
function handleLineEvents(events, ticketSheet, sysSheet, ss) {
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (event.type === "message" && event.message && event.message.type === "text") {
      const userText = event.message.text.trim();
      const sourceType = event.source ? event.source.type : "";
      const sourceGroupId = (sourceType === "group" && event.source.groupId) ? String(event.source.groupId).trim() : "";
      const sourceUserId = (event.source && event.source.userId) ? String(event.source.userId).trim() : "";

      // ①-A 一鍵綁定「個人通知人」（在機器人一對一私訊輸入：綁定通知人888，1 筆報修只扣 1 則額度，省 28 倍！）
      if (userText === BIND_PERSONAL_NOTIFY_CMD) {
        if (sourceType === "user" && sourceUserId) {
          if (sysSheet) {
            saveSystemSetting(sysSheet, "LOCKED_NOTIFY_TARGET_ID", sourceUserId);
          }
          if (event.replyToken) {
            replyLineMessage(
              event.replyToken,
              `✅ 【個人推播通知綁定成功】\n您的通知 ID：${sourceUserId}\n\n之後所有客戶群組的新報修，只會單獨私訊推播給您個人（每筆僅扣 1 則額度，每月免費 200 則＝可收 200 筆！），您收到後可直接一鍵轉傳至工程群組！`
            );
          }
          if (ss) appendPushLog(ss, `✅ 已改綁定個人推播通知人 (${sourceUserId})，每筆僅扣 1 則`);
        } else if (event.replyToken) {
          replyLineMessage(event.replyToken, "⚠️ 請加本機器人為好友後，在「一對一私訊」傳送「綁定通知人888」，即可將推播鎖定在您個人！");
        }
        continue;
      }

      // ①-B 一鍵綁定「工程群組」指令（若想切回推播至群組，在工程群組輸入：綁定工程群組888）
      if (userText === BIND_ENGINEER_GROUP_CMD) {
        if (sourceGroupId) {
          if (sysSheet) {
            saveSystemSetting(sysSheet, "LOCKED_ENGINEER_GROUP_ID", sourceGroupId);
            saveSystemSetting(sysSheet, "LOCKED_NOTIFY_TARGET_ID", sourceGroupId);
            saveSystemSetting(sysSheet, "LINE_GROUP_ID", sourceGroupId);
          }
          const grpName = getLineGroupName(sourceGroupId) || "本群組";
          if (event.replyToken) {
            replyLineMessage(
              event.replyToken,
              `✅ 【工程群組綁定成功】\n群組名稱：${grpName}\n群組 ID：${sourceGroupId}\n\n之後所有客戶群組的報修進件，都會自動同步推播到本群組！`
            );
          }
          if (ss) appendPushLog(ss, `✅ 已綁定鎖定工程群組：${grpName} (${sourceGroupId})`);
        } else if (event.replyToken) {
          replyLineMessage(event.replyToken, "⚠️ 請在「公司工程群組」內傳送此指令，才可進行群組綁定！");
        }
        continue;
      }

      // ①-C 客戶群組免費查詢叫修進度指令（打「查進度」或「查詢進度」，走免費 Reply API 0 額度！）
      if (sourceGroupId && /^(查進度|查詢進度|叫修進度|報修進度)$/.test(userText)) {
        const grpName = getLineGroupName(sourceGroupId) || getLineGroupNamesMap(sysSheet)[sourceGroupId] || "客戶群組";
        if (grpName && grpName !== "客戶群組") saveLineGroupNameMapping(sysSheet, sourceGroupId, grpName);
        const statusUrl = buildGroupStatusUrl(sourceGroupId);
        const rules = getCustomerGroupRules(sysSheet);
        const lockedEngId = String(getSystemSetting(sysSheet, "LOCKED_ENGINEER_GROUP_ID") || ENGINEER_GROUP_ID || "").trim();
        const tData = ticketSheet.getDataRange().getValues();
        const activeList = [];
        for (let r = tData.length - 1; r >= 1; r--) {
          const row = tData[r];
          if (!row[0]) continue;
          if (doesTicketRowBelongToCustomerGroup(row, sourceGroupId, grpName, rules, lockedEngId)) {
            const pub = mapTicketRowToPublicStatus(row);
            if (!pub.isArchived && pub.stageCode !== 4 && pub.stageCode !== 0) {
              activeList.push(pub);
              if (activeList.length >= 10) break;
            }
          }
        }
        let replyMsg = `📋 【${grpName}｜目前處理中叫修進度】\n`;
        if (activeList.length === 0) {
          replyMsg += `目前沒有未完修的進行中案件。\n`;
        } else {
          activeList.forEach((it, idx) => {
            replyMsg += `\n${idx + 1}. ${it.id}｜${it.customer} (${it.model})\n   狀態：${it.stageLabel}`;
          });
          replyMsg += `\n`;
        }
        replyMsg += `\n🔎 完整進度與歷史查詢網頁：\n${statusUrl}`;
        if (event.replyToken) replyLineMessage(event.replyToken, replyMsg);
        continue;
      }

      // ②-1 群組輸入「報修範本 / 叫修範本 / 範本」→ 免費自動回覆最新版 9 項空白報修範本（方便客戶直接長按複製）
      if (/^(?:報修範本|叫修範本|報修格式|叫修格式|範本)$/.test(userText)) {
        const templateMsg =
          `888\n` +
          `叫修\n` +
          `1.客戶名稱/經銷：\n` +
          `2.統編：\n` +
          `3.聯絡人：\n` +
          `4.聯絡電話號碼：\n` +
          `5.地址：\n` +
          `6.機型：\n` +
          `7.機號/序號：\n` +
          `8.保固與否：\n` +
          `9.故障問題：`;
        if (event.replyToken) replyLineMessage(event.replyToken, templateMsg);
        continue;
      }

      // ②-2 防止公告訊息或機器人通知訊息被轉傳時誤觸建單
      if (/【(?:公告|範本更新|客戶群組新報修通知|報修已受理登錄|叫修自動登錄成功|新叫修派工通知)】|^\[公告\]/.test(userText)) {
        continue;
      }

      // ③ 檢查通關密語與報修關鍵字 (維持：包含 888 且包含 報修/叫修/派工)
      const hasPasscode = !LINE_PASSCODE || userText.includes(LINE_PASSCODE);
      const isRepairKeyword = /(報修|叫修|派工)/.test(userText);

      if (hasPasscode && isRepairKeyword) {
        // 取得來源群組名稱並記錄對照表（供客戶群組專屬進度頁精準比對）
        const sourceGroupName = sourceGroupId ? (getLineGroupName(sourceGroupId) || "客戶群組") : "LINE 對話";
        if (sourceGroupId && sourceGroupName && sourceGroupName !== "客戶群組") {
          saveLineGroupNameMapping(sysSheet, sourceGroupId, sourceGroupName);
        }

        // 清除前綴關鍵字與通關密語
        let cleanText = userText.replace(/(報修|叫修|派工)/g, "").replace(new RegExp(LINE_PASSCODE, "g"), "").replace(/^[:：\s]+/, "").trim();
        
        let customer = "LINE 報修";
        let model = "未填寫";
        let serialNumber = "";
        let issue = cleanText || "未填寫故障描述";
        let details = `【LINE 自動進件｜${sourceGroupName}】\n` + userText;

        // 進階正則表達式解析 (支援新版「6.機型：」「7.機號/序號：」分開填寫，並向下相容舊版「6.機型/機號：」)
        let customerMatch = cleanText.match(/(?:^|\n)\s*(?:\d+[\.\、\)\s]*)?(?:客戶名稱\/經銷|客戶名稱|客戶|公司|店名)[：:]\s*([^\n]+)/);
        if (customerMatch) customer = customerMatch[1].trim();

        let modelMatch = cleanText.match(/(?:^|\n)\s*(?:\d+[\.\、\)\s]*)?(?:機型\/機號|設備機型|機型|設備|機器)[：:]\s*([^\n]+)/);
        if (modelMatch) model = modelMatch[1].trim();

        let serialMatch = cleanText.match(/(?:^|\n)\s*(?:\d+[\.\、\)\s]*)?(?:機號\/序號|序號\/機號|原廠序號|設備序號|機身序號|機號|序號|S\/N|SN)[：:]\s*([^\n]+)/i);
        if (serialMatch) serialNumber = serialMatch[1].trim();

        // 向下相容：若客戶仍用舊範本「6.機型/機號：ICP101 / E11SJ...」寫在同一行，自動拆分機型與序號
        if (!serialNumber && model && model.indexOf("/") !== -1) {
          const mParts = model.split("/").map(s => s.trim()).filter(Boolean);
          if (mParts.length >= 2 && /[A-Za-z0-9]{5,}/.test(mParts[1])) {
            model = mParts[0];
            serialNumber = mParts.slice(1).join("/");
          }
        }

        let issueMatch = cleanText.match(/(?:故障問題|問題狀況|問題|故障|狀況|描述)[：:]\s*([\s\S]+)/);
        if (issueMatch) issue = issueMatch[1].trim();

        // 若無欄位標籤，將第一行為客戶名稱，第二行為機型 (Fallback 機制)
        const lines = cleanText.split("\n").map(l => l.trim()).filter(l => l);
        if (customer === "LINE 報修" && lines.length >= 1 && !lines[0].includes("：") && !lines[0].includes(":")) {
          customer = lines[0];
          if (lines.length >= 2 && !lines[1].includes("：") && !lines[1].includes(":")) {
            model = lines[1];
            if (lines.length >= 3) {
              issue = lines.slice(2).join(" ");
            }
          }
        }

        // 讀取現有所有單號，確保新單號 100% 不會與歷史單據撞號（防撞號導致看板去重被隱藏）
        const existingIds = new Set();
        const curLastRow = ticketSheet.getLastRow();
        if (curLastRow > 1) {
          const idCol = ticketSheet.getRange(2, 1, curLastRow - 1, 1).getValues();
          for (let r = 0; r < idCol.length; r++) {
            const v = String(idCol[r][0] || "").trim();
            if (v) existingIds.add(v);
          }
        }

        // 生成 100% 不重複之新單號 T-XXXXX (5碼 10000~99999，並比對現有清單防碰撞)
        const todayStr = formatDateOnly(new Date());
        const nowFull = formatDate(new Date());
        let randomId = "";
        let guard = 0;
        do {
          randomId = "T-" + Math.floor(10000 + Math.random() * 90000);
          guard++;
        } while (existingIds.has(randomId) && guard < 50);
        if (existingIds.has(randomId)) {
          randomId = "T-" + String(new Date().getTime()).slice(-6);
        }

        const initLogs = [{ time: nowFull, action: "案件成立", detail: `【LINE 自動進件｜${sourceGroupName}】登錄叫修單`, actor: "LINE Bot" }];

        // 寫入 Google Sheet (完整 17 欄，含 logs、repairNote 與 serialNumber)
        const newRow = [
          randomId,
          todayStr,
          customer,
          model,
          "未指派",
          5,
          "未執行",
          "",
          "",
          false,
          details,
          "[]",
          nowFull,
          issue,
          JSON.stringify(initLogs),
          "",
          serialNumber
        ];

        ticketSheet.appendRow(newRow);

        const notifyTargetId = getLockedEngineerGroupId(sysSheet);
        const rawLockedEngGroup = (ENGINEER_GROUP_ID && ENGINEER_GROUP_ID.trim()) || (sysSheet ? String(getSystemSetting(sysSheet, "LOCKED_ENGINEER_GROUP_ID") || "").trim() : "");
        const isFromEngineerGroup = Boolean(sourceGroupId && ((rawLockedEngGroup && sourceGroupId === rawLockedEngGroup) || (notifyTargetId && sourceGroupId === notifyTargetId)));

        // ③ 只在「發送報修的那個群組」獨立回覆（免費 Reply API，附帶該群組專屬進度查詢網址）
        const serialLine = serialNumber ? `\n🔢 序號：${serialNumber}` : "";
        if (event.replyToken) {
          const groupStatusLink = sourceGroupId ? `\n\n🔎 隨時查詢叫修進度：\n${buildGroupStatusUrl(sourceGroupId)}\n（或於群組輸入「查進度」）` : "";
          const replyText = isFromEngineerGroup
            ? `✅ 【叫修自動登錄成功】\n📋 單號：${randomId}\n👤 客戶：${customer}\n🖥️ 機型：${model}${serialLine}\n🔧 狀況：${issue}\n\n已自動同步至管理系統「待指派」區域！`
            : `✅ 【報修已受理登錄】\n📋 單號：${randomId}\n👤 客戶：${customer}\n🖥️ 機型：${model}${serialLine}\n🔧 狀況：${issue}\n\n已自動建單並同步通知工程團隊，將儘速為您安排處理！${groupStatusLink}`;
          replyLineMessage(event.replyToken, replyText);
        }

        // ④ 若報修來自「客戶群組 / 其他對話」，同步推播到鎖定之通知目標（移除 888 與 叫修/報修/派工 觸發字，轉傳至工程群組絕不重複建單）
        if (notifyTargetId && !isFromEngineerGroup) {
          try {
            const safeForwardText = userText
              .replace(/^\s*888\s*$/gm, "")
              .replace(/(^|\s)888(\s|$)/g, "$1$2")
              .replace(/^\s*(?:報修|叫修|派工)[：:\s]*$/gm, "")
              .replace(/(?:報修|叫修|派工)[：:]\s*/g, "")
              .replace(/\n{3,}/g, "\n\n")
              .trim();
            const engPushText =
              `🔔 【客戶群組新報修通知】\n` +
              `📣 來源群組：${sourceGroupName}\n` +
              `📋 單號：${randomId}\n` +
              `👤 客戶：${customer}\n` +
              `🖥️ 機型：${model}${serialLine}\n` +
              `🔧 問題狀況：${issue}\n` +
              `📝 報修內容：\n${safeForwardText}\n\n` +
              `已自動寫入系統「待指派」區，請安排工程師處理！`;
            pushLineMessage(notifyTargetId, engPushText);
            if (ss) appendPushLog(ss, `✅ 已將 ${randomId} (${sourceGroupName}) 同步推播至通知目標 (${notifyTargetId})`);
          } catch (pushErr) {
            if (ss) appendPushLog(ss, `❌ 推播通知失敗 (${randomId}): ${pushErr.toString()}`);
          }
        } else if (!notifyTargetId) {
          if (ss) appendPushLog(ss, `⚠️ 尚未綁定通知目標 ID，略過推播 (${randomId}｜來源：${sourceGroupName})。請私訊機器人傳送「${BIND_PERSONAL_NOTIFY_CMD}」完成綁定！`);
        }
      }
    }
  }
}

/**
 * 發送 LINE 主動推播訊息 (Push API，僅供推播至鎖定之工程群組)
 */
function pushLineMessage(targetId, text) {
  if (!LINE_CHANNEL_ACCESS_TOKEN || !targetId) return;
  const url = "https://api.line.me/v2/bot/message/push";
  const payload = {
    to: targetId,
    messages: [{ type: "text", text: text }]
  };
  const resp = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + LINE_CHANNEL_ACCESS_TOKEN },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  const code = resp.getResponseCode();
  if (code !== 200) {
    throw new Error("LINE Push API 失敗 (" + code + "): " + resp.getContentText());
  }
}

/**
 * 發送 LINE 回覆訊息
 */
function replyLineMessage(replyToken, text) {
  if (!LINE_CHANNEL_ACCESS_TOKEN) return;
  const url = "https://api.line.me/v2/bot/message/reply";
  const payload = {
    replyToken: replyToken,
    messages: [{ type: "text", text: text }]
  };
  UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + LINE_CHANNEL_ACCESS_TOKEN },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

function respondJSON(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function formatDate(d) {
  if (!d) return "";
  const dateObj = new Date(d);
  if (isNaN(dateObj.getTime())) return String(d);
  return Utilities.formatDate(dateObj, "GMT+8", "yyyy-MM-dd HH:mm:ss");
}

function formatDateOnly(d) {
  if (!d) return "";
  const str = String(d).trim();
  if (!str) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dateObj = new Date(str);
  if (isNaN(dateObj.getTime())) return str.split("T")[0].split(" ")[0];
  return Utilities.formatDate(dateObj, "GMT+8", "yyyy-MM-dd");
}

const FOLDER_NAME = "叫修系統照片附件";

function getOrCreateDriveFolder() {
  const folders = DriveApp.getFoldersByName(FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  } else {
    const folder = DriveApp.createFolder(FOLDER_NAME);
    folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return folder;
  }
}

function saveImageToDrive(base64Data, fileName) {
  try {
    const folder = getOrCreateDriveFolder();
    const contentType = base64Data.substring(5, base64Data.indexOf(';'));
    const bytes = Utilities.base64Decode(base64Data.substring(base64Data.indexOf(',') + 1));
    const isPdf = contentType.includes('pdf') || (fileName && fileName.toLowerCase().endsWith('.pdf'));
    const defaultName = isPdf ? ("repair_doc_" + new Date().getTime() + ".pdf") : ("repair_image_" + new Date().getTime() + ".jpg");
    
    const blob = Utilities.newBlob(bytes, contentType, fileName || defaultName);
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    
    const fileId = file.getId();
    const url = isPdf ? ("https://drive.google.com/file/d/" + fileId + "/view") : ("https://lh3.googleusercontent.com/d/" + fileId);
    return { status: "success", url: url, fileId: fileId };
  } catch(err) {
    return { status: "error", message: err.toString() };
  }
}


function getSystemSetting(sysSheet, key) {
  const data = sysSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === key) return data[i][1];
  }
  return null;
}

function saveSystemSetting(sysSheet, key, value) {
  const data = sysSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === key) {
      sysSheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sysSheet.appendRow([key, value]);
}

function sendLineGroupDispatchNotification(targetId, ticket) {
  if (!LINE_CHANNEL_ACCESS_TOKEN || !targetId) return;
  const url = "https://api.line.me/v2/bot/message/push";
  const engName = (ticket.engineer || "未指派").split(" ")[0];
  const message = {
    to: targetId,
    messages: [
      {
        type: "text",
        text: `🔔 【新叫修派工通知】\n\n👤 負責工程師：@${engName}\n🏢 客戶名稱：${ticket.customer || "未填寫"}\n🔧 報修機型：${ticket.model || "未填寫"}\n⚠️ 問題狀況：${ticket.issue || "未填寫"}\n⏱️ 派工時效：${ticket.slaDays || 3} 天\n📝 詳細備註：${ticket.details || "無"}`
      }
    ]
  };
  const options = {
    method: "post",
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + LINE_CHANNEL_ACCESS_TOKEN
    },
    payload: JSON.stringify(message),
    muteHttpExceptions: true
  };
  const resp = UrlFetchApp.fetch(url, options);
  const code = resp.getResponseCode();
  const text = resp.getContentText();
  Logger.log("LINE Push Response: " + code + " " + text);
  if (code !== 200) {
    throw new Error("LINE Push API 失敗 (" + code + "): " + text);
  }
}

function testSendPushNotification() {
  const { ss, sysSheet } = getDbSheets();
  appendPushLog(ss, "▶ 手動點擊「執行」測試推播功能中...");
  let targetId = getLockedEngineerGroupId(sysSheet) || getSystemSetting(sysSheet, "LINE_USER_ID");
  if (!targetId) {
    Logger.log("❌ 找不到鎖定的工程群組 ID，請先在工程群組傳送「綁定工程群組888」");
    return;
  }
  const testTicket = {
    id: "TEST-001",
    customer: "測試客戶 - 全家門市",
    model: "測試機型 X-100",
    engineer: "廖聖典 Max",
    issue: "測試派工即時通知功能",
    slaDays: 3,
    details: "這是一則測試訊息，用以確認 LINE 推播功能已成功連線！"
  };
  sendLineGroupDispatchNotification(targetId, testTicket);
  Logger.log("✅ 已發送測試推播至 Target ID: " + targetId);
}


function appendPushLog(ss, msg) {
  try {
    let logSheet = ss.getSheetByName("推送日誌");
    if (!logSheet) {
      logSheet = ss.insertSheet("推送日誌");
      logSheet.appendRow(["時間", "詳細紀錄"]);
      logSheet.getRange(1, 1, 1, 2).setFontWeight("bold").setBackground("#1e293b").setFontColor("#ffffff");
    }
    logSheet.appendRow([new Date().toLocaleString("zh-TW", {timeZone: "Asia/Taipei"}), msg]);
  } catch(e) {}
}


/**
 * 專用權限觸發測試：在選單選擇 testAuth 點擊「▶ 執行」，100% 強制觸發 DriveApp.Folder.createFile 完整授權視窗
 */
function testAuth() {
  const folder = getOrCreateDriveFolder();
  // 強制調用 createFile 觸發 Google Drive 完整寫入授權
  const testBlob = Utilities.newBlob("auth_verify", "text/plain", "auth_test.txt");
  const testFile = folder.createFile(testBlob);
  testFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const fileId = testFile.getId();
  testFile.setTrashed(true); // 測試完成自動清理
  Logger.log('🎉 恭喜！Google Drive (包含 createFile) 完整權限已 100% 授權成功！測試檔案 ID: ' + fileId);
}
