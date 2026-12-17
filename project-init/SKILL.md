---
name: project-init
description: 在新 repo 裝好檢查、CI、開工 hook 與 CLAUDE.md。新專案第一天用一次。
disable-model-invocation: true
---

# project-init

讓新 repo 從第一個功能 commit 起就有檢查。規則與檢查全部放在 repo 裡，換人、換電腦都照樣生效。

## 1. 確認前提

- 在 git repo 內，且有 `docs/agents/issue-tracker.md`。沒有的話，請使用者先打 `/mattpocock-skills:setup-matt-pocock-skills`，選 GitHub Issues。
- 用 `AskUserQuestion` 問兩題（從 repo 或對話看得出來的就不問）：
  1. 一個人做，還是多人？
  2. 用什麼語言與框架？

## 2. 放檔案

在 repo 根目錄執行，`<模式>` 是 `solo` 或 `team`：

```
sh ~/.claude/skills/project-init/init.sh <模式>
```

它只建立不存在的檔案；列為「已存在，略過」的，逐一打開，把範本裡缺的部分併進去。`CLAUDE.md` 已由上一步建立時也一樣。

## 3. 填滿

- `scripts/verify`：換成這個專案真正的檢查，依序是格式或 lint、型別、測試。沒填之前它會失敗，這是刻意的。還沒有程式碼時，先建最小骨架和一個會跑的測試。
- `.github/workflows/ci.yml`：補上安裝工具鏈的步驟，檢查一律呼叫 `scripts/verify`。
- `README.md`、`CLAUDE.md`：把每個 `<…>` 換成內容。

完成條件：`git grep -nE '<[^>]*(填|專案名)[^>]*>' -- README.md CLAUDE.md scripts .github` 沒有輸出。

## 4. 證明檢查有用

1. 故意弄壞一個測試並 commit，確認被擋下。
2. 還原，commit，確認通過。
3. 使用者同意推送後，看 CI 跑完是綠的。

多人模式再加一項：給使用者 main 的保護設定（要求 PR、一位核准、CI 通過），由使用者確認後才套用。

完成條件：回覆中貼出第 1 步被擋下的輸出。

## 之後才建立的檔案

第一個用語定案時建 `GLOSSARY.md`，第一個難回頭的決定出現時建 `docs/adr/`，第一條需要 reviewer 判斷的寫法出現時建 `CODING_STANDARDS.md`。下一步請使用者打 `/mattpocock-skills:grill-with-docs`。
