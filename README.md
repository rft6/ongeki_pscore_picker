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
