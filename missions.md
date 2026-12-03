# ミッション

デビルロード討伐後、各プレイヤーに4件を解放するローカル対戦用の追加機能。
解放前の行動は集計しない。途中保存から再開した場合も、進捗・受取済み状態はプレイヤーごとに保持する。
サイコロを振る前と、通常・サイコロ系アイテムの移動先選択中／移動中に開ける。
移動中は元の操作ロックを保持し、開いている間は1マス分の移動完了後に待機する。閉じると残りの移動を続ける。
移動中の報酬受取は、残り歩数・経路・所持金・受取済み印を一緒に「移動中」として保存する。

- `mission-rules.js`: 条件・報酬・進捗・一度だけの受取。現在の報酬は各5,000G。
- `missions.js`: マップの入口、一覧、報酬受取、既存セーブとの接続。
- `missions.css`: ミッション内に限定した表示設定。

一時停止は `missions.js` 冒頭の `ENABLED` を `false` にする。
取り外す場合は `index.html` の `Optional missions` コメント直下のCSS/JS計3行を外す。
既存ファイルの `window.Missions?.` 呼出しはそのままで動作する。
既に受け取ったゴールドを取り消したり、保存済みの進捗を初期化したりする処理はない。

購入成功・通常モンスター討伐・実際の資産配当加算時だけ進捗を記録する。
報酬のゴールドと受取済み印は同期的に変更し、既存の保存処理で同じレコードへ保存する。
一覧の「報酬を受け取る」を押すとその場で加算し、行を約0.5秒でフェードアウトして削除する。別の受取画面は開かない。
保存の再試行では報酬を加算しない。連打中は操作をロックする。
オンライン時は入口・進捗記録・報酬付与を無効にし、サーバー管理の所持金を変更しない。

定義の `series` / `level` / `nextId` は今後の段階式依頼用。現時点で追加レベルや単発イベントは発生しない。

検証: `node --test tests/missions.test.cjs tests/first-boss-blizzard.test.cjs tests/local-match-save.test.cjs`
移動中の操作と待機: `node --test tests/missions-movement.test.cjs`
ブラウザ検証: `node tests/run-next-indicator-browser.cjs <出力先> missions-browser.html`
移動中のブラウザ検証: `node tests/run-next-indicator-browser.cjs <出力先> missions-movement-browser.html`
専用の非表示Chrome・一時プロファイルで852×393の表示、受取、保存失敗後の再試行、実際の再読み込みを検証する。
