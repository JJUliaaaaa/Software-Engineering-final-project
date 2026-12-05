"use strict";

const team = (name = "", roster = []) => ({name, roster});
const drafts = [team(), team()];
const storageKey = "volley-desk-rosters-v1";
let legacy = [];
try { const stored = JSON.parse(localStorage.getItem(storageKey)); if (Array.isArray(stored)) legacy = stored; } catch {}
let saved = legacy;
let saving = false;

let demoReady = false;

function updateRosters(rosters) {
  const names = new Set(rosters.map(item => item.name));
  saved = legacy.filter(item => !names.has(item.name)).concat(rosters.map(item => ({...item, server: true})));
}

function editRoster(index) {
  const selected = new Set(drafts[index].roster);
  const grid = numberGrid(Array.from({length:100}, (_, i) => i), n => selected.has(n), (n, choice) => {
    if (selected.has(n)) selected.delete(n); else selected.add(n);
    choice.setAttribute("aria-pressed", selected.has(n));
  });
  openDialog("選擇隊伍 " + (index + 1) + " 球員號碼", grid, [["取消"], ["確定", () => {
    drafts[index].roster = [...selected].sort((a,b) => a-b);
    renderSetup();
  }, "primary"]]);
}
async function saveRoster(index) {
  if (saving) return;
  const draft = clone(drafts[index]);
  draft.name = draft.name.trim();
  if (!draft.name || !draft.roster.length) { say("請先輸入隊名並選擇球員。"); return; }
  saving = true;
  try {
    await initialLoad;
    updateRosters(await request("/api/rosters", {name: draft.name, roster: draft.roster}));
    renderSetup();
    say("已儲存「" + draft.name + "」的名單。");
  } catch {
    say("無法儲存名單，請確認伺服器正在執行後再試一次。");
  } finally {
    saving = false;
  }
}

function manageRosters() {
  const body = document.createElement("div");
  const select = document.createElement("select");
  select.className = "field";
  select.setAttribute("aria-label", "要管理的名單");
  for (const roster of saved.filter(item => item.server)) select.add(new Option(roster.name));
  if (!select.options.length) {
    message("管理名單", "目前沒有儲存在伺服器的名單。", [["關閉"]]);
    return;
  }
  const input = document.createElement("input");
  input.className = "field";
  input.maxLength = 40;
  input.placeholder = "新隊名";
  input.setAttribute("aria-label", "新隊名");
  body.append(select, input);
  openDialog("管理名單", body, [
    ["關閉"],
    ["改名", () => {
      const newName = input.value.trim();
      if (!newName) { say("請輸入新隊名。"); return; }
      changeRoster("rename", select.value, newName);
    }],
    ["刪除", () => message("刪除名單", "確定刪除「" + select.value + "」的已儲存名單？", [
      ["取消"], ["確認刪除", () => changeRoster("delete", select.value), "primary"]
    ])]
  ]);
}

async function changeRoster(action, name, newName) {
  if (saving) return;
  saving = true;
  try {
    const rosters = await request("/api/rosters/" + action, {name, newName});
    legacy = legacy.filter(item => item.name !== name);
    try { localStorage.setItem(storageKey, JSON.stringify(legacy)); } catch {}
    updateRosters(rosters);
    renderSetup();
    say(action === "rename" ? "名單已改名。" : "名單已刪除。");
  } catch (status) {
    say(status === 409 ? "已有同名隊伍，請使用其他隊名。" : "無法更新名單，請重新整理後再試。");
  } finally {
    saving = false;
  }
}

function renderSetup() {
  el("teams").replaceChildren(...drafts.map((draft, i) => {
    const card = document.createElement("section");
    card.className = "card";
    card.innerHTML = '<h2>隊伍 '+(i+1)+'</h2><label class="label" for="name-'+i+'">隊伍名稱</label><input class="field" id="name-'+i+'" maxlength="40"><label class="label" for="saved-'+i+'">已儲存名單</label><select class="field" id="saved-'+i+'"></select><p class="label">球員號碼</p><div class="chips"></div><div class="actions"></div>';
    const input = card.querySelector("input");
    input.value = draft.name;
    input.placeholder = "隊伍 " + (i+1);
    input.oninput = () => { draft.name = input.value; };
    const select = card.querySelector("select");
    select.add(new Option(saved.length ? "選擇已儲存的隊伍" : "目前沒有已儲存名單", ""));
    saved.forEach((item, index) => select.add(new Option(item.name, index)));
    select.onchange = () => {
      if (select.value === "") return;
      drafts[i] = clone(saved[Number(select.value)]);
      renderSetup();
      say("已載入隊伍名單。");
    };
    const chips = card.querySelector(".chips");
    if (!draft.roster.length) chips.textContent = "尚未選擇球員";
    for (const n of draft.roster) {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = "#" + n;
      chips.append(chip);
    }
    card.querySelector(".actions").append(button("選擇球員", () => editRoster(i)), button("儲存名單", () => saveRoster(i)));
    return card;
  }));
}

function newGame(demo = false) {
  return {
    mode: Number(document.querySelector('[name="mode"]:checked').value),
    teams: drafts.map((draft,i) => ({
      name: draft.name.trim() || "隊伍 " + (i + 1), roster: [...draft.roster], score:0, wins:0, timeouts:0,
      lineup: demo ? draft.roster.slice(0,6) : Array(6).fill(null),
      libero: demo ? draft.roster[6] : null, middles: demo ? [draft.roster[2], draft.roster[5]] : []
    })),
    sides:[0,1], serving:0, switched:false, history:[], finished:false, pending:null, events:[]
  };
}

el("manage-rosters").onclick = manageRosters;
el("demo").onclick = () => {
  drafts[0]=team("晨光隊",[1,3,5,7,9,11,15,18]);
  drafts[1]=team("海風隊",[2,4,6,8,10,12,16,20]);
  demoReady = true;
  renderSetup();
  say("已載入示範名單，開始比賽時會帶入先發站位。");
};
el("start").onclick = () => {
  const canFill = demoReady && drafts.every(t => t.roster.length >= 7);
  startSavedMatch(newGame(canFill));
};

renderSetup();
const initialLoad = request("/api/rosters").then(rosters => {
  updateRosters(rosters);
  renderSetup();
}).catch(() => {
  say("無法載入伺服器名單，請確認伺服器正在執行後重新整理。");
});
