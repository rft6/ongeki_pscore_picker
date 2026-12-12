# オンゲキPスコア候補作成プログラム

## 概要
オンゲキのPスコアでレートが上がりやすい曲の候補を作成する

## 現在レート情報
https://ongeki-net.com/ongeki-mobile/home/ratingTargetMusic/

## 現在スコア情報
[BASIC] https://ongeki-net.com/ongeki-mobile/record/musicScoreLevel/search/?version=99&diff=0
[NORMAL] https://ongeki-net.com/ongeki-mobile/record/musicScoreLevel/search/?version=99&diff=1
[EXPERT] https://ongeki-net.com/ongeki-mobile/record/musicScoreLevel/search/?version=99&diff=2
[MASTER] https://ongeki-net.com/ongeki-mobile/record/musicScoreLevel/search/?version=99&diff=3
[LUNATIC] https://ongeki-net.com/ongeki-mobile/record/musicScoreLevel/search/?version=99&diff=10

## ブックマークレット
以下をブックマークのURL欄に登録し、オンゲキNET上で実行する。
GitHub Pagesで公開している `js/picker.js` を読み込んで実行する。

```
javascript:(function(){var s=document.createElement('script');s.src='https://rft6.github.io/ongeki_pscore_picker/js/picker.js?t='+Date.now();document.body.appendChild(s);})();
```

※ `?t=` はブラウザキャッシュ回避用（更新した picker.js が即反映されるようにする）

## 候補曲の表示
ブックマークレットを実行すると、プラチナスコア枠の合計値を増やせる曲の候補を、上げやすい順に10件ページ上に表示する。

### 進捗表示
集計中は画面上部に進捗パネルを表示する。全処理を一覧にし、それぞれの状態を表示する。

| 状態 | 意味 |
| --- | --- |
| ✔ 完了 | 終わった処理 |
| ▶ 進行中 | 実行中の処理 |
| ・ 未着手 | これから行う処理 |
| － スキップ | 不要なため行わない処理 |

処理は次の順に進む。

1. オンゲキNETへのログインとオンゲキプレミアムコース加入の確認（[ユーザー設定ページ](https://ongeki-net.com/ongeki-mobile/home/userOption/)を1回取得し、ログインページへ移らなければログイン済み、コース表示でコースを確認。加入していない場合はメッセージを表示して終了）
2. プラチナスコア枠の曲と譜面定数データの取得（譜面定数データは1.の確認と並行して取得を始める）
3. BASIC / ADVANCED / EXPERT / MASTER / LUNATIC のスコア取得（難易度ごとに1行ずつ表示。取得を省いた難易度はスキップと表示。同時に取得するのは1ページだけで、取得したページを解析する間に次のページの取得を始める）
4. 候補曲の計算

集計が終わると進捗パネルは消え、候補曲の一覧が表示される。エラーで中断した場合も進捗パネルを消してからメッセージを表示する。

### 求め方
1. レート対象曲ページからプラチナスコア枠の曲を取得し、各曲のレート値を計算する
2. 枠内で最も低いレート値を「枠の下限」とする（枠が50曲埋まっていない場合は 0）
3. 各難易度のスコアページから各譜面のプラチナスコアを取得する
   - 譜面定数データにある最も高い譜面定数で☆5にしても枠の下限を超えない難易度は、候補曲が出ないため取得を省く
4. 枠外の譜面ごとに、枠の下限を超えるレート値になる☆の数と、そのために必要なプラチナスコアを求める
5. 必要なプラチナスコアが少ない順に並べ、上位10件を表示する（同じ場合はプラチナスコアの理論値が大きい順、それも同じ場合は合計値の上昇量が大きい順）

### 表示項目
| 項目 | 内容 |
| --- | --- |
| 曲名・難易度 | 候補の譜面 |
| レベル | 譜面のレベル表記（例: 13, 13+） |
| 譜面定数 | `score_const.json` の譜面定数。「?」付きは推測値（取りうる値の中で最も低い値） |
| 現在 | 現在の☆の数とプラチナスコア（現在値 / 理論値） |
| 目標 | 枠の下限を超えるのに必要な☆の数と、そのプラチナスコア |
| 必要Pスコア | 目標までに必要なプラチナスコア（目標 − 現在値） |
| レート | 目標を達成した場合の曲のレート値。括弧内は枠の合計値の上昇量 |

### 対象外の譜面
- プラチナスコア枠に入っている譜面
- 未プレイの譜面（プラチナスコアの理論値が分からないため）
- ☆5 にしても枠の下限を超えられない譜面
