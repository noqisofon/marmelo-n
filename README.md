# marmelo-n
Apple II のエミュレーターのようなそうじゃないようななにか。

## 動かし方

`index.html` をブラウザで開くだけです（ビルド不要）。
画面をクリックするかキーを押すと電源が入り、ピポッと鳴って `MARMELO /\/` と `(C) 1979 MARMELO COMPUTER` が出ます。

## 収録ソフト

ディスクにはソフトが入っています。`CATALOG` で一覧を出し、`RUN 名前` で読み込んで動かします（`LOAD 名前` は読み込むだけ）。

```
]CATALOG

DISK VOLUME 254

 A 030 CLAY1
 A 030 CLAY2
 A 030 CLAY3

]RUN CLAY1
```

- **エドワード・クレイの事件簿**（`CLAY1`〜`CLAY3`）: 大手探偵局の末端調査員エドワード・クレイの探偵 ADV。`SEARCH TEA` `TALK PIERRE` `GO KITCHEN` `ACCUSE PIERRE` のように動詞と名詞を打って進めます（名詞は頭の 2 文字以上でいい。`HELP` で一覧）。証拠を集めて犯人を当てれば解決、3 回まちがえるとクビ。ときどき事務員のマリー＝シエラ・ウィリアムズから書類の催促の電話がかかってきます。どこを切っても同じ顔の金太郎飴シリーズで、エンジンは全話共通、話ごとに違うのは `DATA` に書いたシナリオだけ（`disk/clay.js`）。新しい話は `episode('CLAY4', ...)` を 1 つ足せばできます

収録ソフトは `disk/` の下の JS ファイルが `Marmelo.Disk.add(名前, 行の配列)` で登録し、`index.html` で読み込みます。

## Marmelo BASIC

`]` プロンプトで行番号つきの行を打つとプログラムとして保存され、番号なしの行はすぐ実行されます。

```
10 REM *** KAZUATE ***
20 N=INT(RND(1)*100)+1
30 T=0
40 PRINT "1-100 NO KAZU WO ATETE NE"
50 INPUT "KAZU? ";G
60 T=T+1
70 IF G<N THEN PRINT "MOTTO OOKII": GOTO 50
80 IF G>N THEN PRINT "MOTTO CHIISAI": GOTO 50
90 PRINT "ATARI! ";T;" KAI DE ATETA"
RUN
```

後期版の `WHILE` と `ELSE` を使うと GOTO なしで書けます。

```
10 N=INT(RND(1)*100)+1: G=0: T=0
20 WHILE G<>N
30 INPUT "KAZU? ";G: T=T+1
40 IF G<N THEN PRINT "MOTTO OOKII" ELSE IF G>N THEN PRINT "MOTTO CHIISAI"
50 WEND
60 PRINT "ATARI! ";T;" KAI DE ATETA"
```

`SUB` とブロック IF を使うと、もっと大きなプログラムも組み立てやすくなります。

```
10 SCORE=0
20 CALL ROUND(1): CALL ROUND(2)
30 PRINT "SCORE: ";SCORE
40 END
100 SUB ROUND(R)
110 LOCAL N, G
120 N=INT(RND(1)*10)+1
130 INPUT "0-10? ";G
140 IF G=N THEN
150   PRINT "ATARI!": SCORE=SCORE+10
160 ELSEIF ABS(G-N)<=1 THEN
170   PRINT "OSHII! ";N: SCORE=SCORE+3
180 ELSE
190   PRINT "HAZURE ";N
200 END IF
210 END SUB
```

### グラフィックと重ね表示

`HGR` で 280×192 の高解像度画面になり、`HCOLOR=` で色（0〜7）を選んで `HPLOT` で点や線を描きます。

```
10 HGR
20 HCOLOR=3
30 HPLOT 0,0 TO 70,48 TO 70,143 TO 0,191
40 HPLOT 279,0 TO 209,48 TO 209,143 TO 279,191
50 HCOLOR=5: HPLOT 110,70 TO 170,70 TO 170,143 TO 110,143 TO 110,70
```

本物の Apple II はテキスト画面とグラフィック画面のどちらか一方しか出せませんが、`/\/` は**重ねて出せます**。
`SHOW HGR,TEXT` と書くと、HGR の絵の上に 24 行ぶんのテキストが重なります（テキストの背景は透明）。3D ダンジョンを HGR に描いて、上にステータスを TEXT で出す、といった使い方ができます。

- `TEXT` テキストだけの画面に戻す（絵は消えない）。`HGR` 高解像度画面を黒で消して混合モード（上 20 行ぶんが絵、下 4 行がテキスト）にする。ここまでは Applesoft と同じで、昔のプログラムはそのまま動く
- `HCOLOR=n` 0 黒、1 緑、2 紫、3 白、4 黒、5 オレンジ、6 青、7 白。0〜7 以外は `?ILLEGAL QUANTITY`
- `HPLOT x,y` で点、`HPLOT x,y TO x,y TO …` で折れ線、`HPLOT TO x,y` で前に描いた点から線を引く。x は 0〜279、y は 0〜191（外は `?ILLEGAL QUANTITY`）
- `SHOW レイヤー,レイヤー,…` 書いたレイヤーだけを全画面で重ねて出す（混合モードは終わる）。重なり順は書いた順に関係なく、奥から HGR → GR → TEXT。`SHOW HGR` で絵だけ、`SHOW TEXT` でテキストだけ。今使えるレイヤーは `HGR` と `TEXT`（`GR` はこれから）
- `HPLOT TO x,y` で始めた線は、今の `HCOLOR` ではなく最後に打った点の色で引きます（Applesoft と同じ）。色を変えたら `HPLOT x,y TO …` と始点から書きます
- `SHOW HGR` で TEXT を隠していても、エラーや `Ctrl-C` で止まったときと `INPUT` を待つときは TEXT を自動で重ねて出します（絵は残る）。正常に終わったときと `GET` を待つときは絵だけのままなので、`TEXT` と打って戻ってください
- 画面は本物のモニターと同じく 4:3 で、HGR の点は少し横長に、文字も横に広めに出ます

いまわかるもの:

- コマンド: `RUN [行]` `LIST [n][-m]` `NEW`、行番号だけ打つとその行を消す
- ディスク（DOS 3.3 風）: `CATALOG`、`LOAD 名前`、`RUN 名前`（`"名前"` とクォートしてもいい）。プログラムの中から `RUN 名前` で別のソフトに切り替えられる。ないときは `FILE NOT FOUND`
- 文: `PRINT`（`;` `,`）、`LET`（省略可）、`IF … THEN 文|行`、`IF … GOTO 行`、`GOTO`、`GOSUB 行` / `RETURN`、`ON X GOTO|GOSUB 行,行,…`、`FOR … TO … STEP`、`NEXT [I,J]`、`DIM A(10),B$(3,4)`、`INPUT ["見出し";] A,B$,C(I)`、`END`、`REM`、`:` で 1 行に複数
- `DATA 1, "A,B", ABC` / `READ A, B$, C$` / `RESTORE`。`DATA` はクォートの外の `:` までをそのまま項目として読む。数の変数に数でない項目を読むと DATA の行の `?SYNTAX ERROR`、項目がなくなると `?OUT OF DATA`。`RUN` すると先頭の `DATA` から読み直す
- `HOME` で画面を消す。`GET A$` でキーを 1 つ待つ（Enter 不要、画面に出ない。Enter は `CHR$(13)`、矢印キーは Apple IIe と同じ番号）。`GET N` は数字キーならその数、それ以外は `?SYNTAX ERROR`。`GET` は直接モードでは使えない
- 式: `+ - * / ^`、`= <> < > <= >=`、`AND OR NOT`、数値変数 `A`、文字列変数 `A$`
- 配列: `DIM A(N)` で添字 0〜N。DIM しないで使うと各次元 0〜10 で自動的にできる。何次元でも可。`A` と `A(1)` は別物
- 関数: `RND(x)` `INT(x)` `ABS(x)`
- 文字列関数: `LEN(s$)` `LEFT$(s$,n)` `RIGHT$(s$,n)` `MID$(s$,i[,n])` `STR$(x)` `VAL(s$)` `CHR$(n)` `ASC(s$)`。文字列は 255 文字まで（超えると `?STRING TOO LONG`）。`PRINT CHR$(7)` でベルが鳴る
- 後期版の構文（Applesoft にはない。GW-BASIC 風）:
  - `IF … THEN 文|行 ELSE 文|行`。どちら側も行末か次の `ELSE` まで続く。`ELSE` はいちばん近い、まだ `ELSE` のない `IF` と組になるので `IF A THEN … ELSE IF B THEN … ELSE …` と書ける。`ELSE` の前の `:` はあってもなくてもいい
  - `WHILE 条件` … `WEND`。何行にまたがってもよく、入れ子にもできる。条件が偽なら対応する `WEND` の次へ飛ぶ。`?WHILE WITHOUT WEND` `?WEND WITHOUT WHILE`
  - `WHILE` と `WEND` の組は `IF` の中かどうかを見ずに数えるので、`IF … THEN WEND` のように `IF` の中に `WEND` を書かないでください（後ろの `WEND` が組を見つけられず `?WEND WITHOUT WHILE` になる）。ループを途中で次に進めたいときは `GOTO` で最後の `WEND` へ飛びます
- 後期版の構文（QuickBASIC 風の形、BBC BASIC 風の変数）:
  - ブロック IF: `THEN` で行が終わる `IF` は、`ELSEIF 条件 THEN` / `ELSE` / `END IF` までの組になる。入れ子にでき、`ELSEIF` はいくつでも書ける。飛ばす側の行は実行しないので、壊れた行があってもエラーにならない（`IF` `ELSE` `SUB` が書かれた壊れた行を除く）。`?IF WITHOUT END IF`
  - ブロックの `ELSE` は行の頭に書く（`IF` のない行の途中の `ELSE` は `?SYNTAX ERROR`）。`ELSEIF` と `END IF` は行の途中にも書ける（`PRINT 1: END IF`）。`ELSE` と `ELSEIF … THEN` の後ろには `:` なしで文を続けられる
  - 1 つのブロック IF に `ELSE` を 2 つ書いたり、`ELSE` の後に `ELSEIF` を書いたりすると、そこに来たとき `?SYNTAX ERROR`。組になるブロック IF のない `ELSE` / `ELSEIF`（1 行 IF の `ELSE` を次の行に書いたときなど）は `?ELSE WITHOUT IF`
  - 1 行 `IF` の後ろ（同じ行）にブロックの文（`THEN` で終わる `IF`、`ELSE`、`ELSEIF`、`END IF`、`SUB`、`END SUB`）は書けない。1 行 `IF` は行末まで効くので、組み立てが条件しだいで変わってしまうため
  - `SUB 名前(A, B$)` … `END SUB` で定義し、`CALL 名前(式, 式)` で呼ぶ（引数がなければ括弧は省略可）。上から流れてきた `SUB` は中身を飛ばす。1 行にまとめて `SUB F(X): PRINT X: END SUB` とも書ける
  - 引数は値渡しで、`SUB` の中だけの変数になる。ほかの変数は外と共有。`LOCAL A, B$` と書いた変数も `SUB` の中だけのもので、0 か空文字列から始まり、出るときに元の値に戻る（配列は共有のみ）
  - `EXIT SUB` で途中で抜ける。`SUB` の中の `FOR` `WHILE` や戻っていない `GOSUB` は抜けるときに捨てる。`SUB` は自分自身も呼べる（`GOSUB` と合わせて 1000 段まで）
  - `SUB` から `GOTO` で外に出ないでください。`GOSUB` から `GOTO` で出たときと同じく、引数や `LOCAL` の変数が元に戻らず、呼び出しの枠も残ったままになる（繰り返すと `?OUT OF MEMORY`）
  - `WHILE` … `WEND` とブロック IF は `SUB` をまたげない（`SUB` の外の `WHILE` と中の `WEND` は組にならない）
  - `RETURN` では `SUB` を抜けられない（`?RETURN WITHOUT GOSUB`）。`SUB` の外の `END SUB` `EXIT SUB` `LOCAL` は `?NOT IN SUB`
  - エラー: `?UNDEF'D SUB` `?ARGUMENT COUNT`（引数の数が違う）`?SUB WITHOUT END SUB`（`SUB` の中に `SUB` を書いたときも）`?END SUB WITHOUT SUB` `?DUPLICATE DEFINITION`
  - ブロック IF と `SUB` は直接モードでは使えない（`?ILLEGAL DIRECT`）。`CALL` は使える
- `Ctrl-C` で実行を止める（`BREAK IN 10`）
- エラーは Applesoft 風（`?SYNTAX ERROR IN 20` など）

わざと Applesoft と違うところ:

- 識別子は英数字の最長一致で読みます（`SCORE` は `SC OR E` にならない）。その代わり `FORI=1TO10` のように詰めて書くのは通りません
- 変数名は全文字が有効です（本物は先頭 2 文字だけ）
- 関数名（`LEN` `INT` など）も識別子なので、括弧なしで書くと普通の変数になります（本物では `?SYNTAX ERROR`）
- 小文字はそのまま小文字で表示します（本物の II/II+ には小文字がない）
- `PRINT` で出す制御文字は `CHR$(13)` と `CHR$(10)` が改行、`CHR$(7)` がベルで、ほかは何も出しません（本物の画面はバックスペースなども動く）
- `ASC` は 256 以上の番号も返します（`ASC("あ")` は 12354）。`CHR$` は 0〜255 だけなので、そういう文字は往復できません
- `GOSUB` の入れ子は 1000 段まで（本物はスタックが小さく、深く入れ子にすると `?OUT OF MEMORY`）。配列の要素は合計 100 万個まで
- `ON X GOTO 100,200,ZZ` のように行番号の並びに誤りがあると、どれが選ばれても `?SYNTAX ERROR` です（本物は選ばれた番号より後ろを読まないので、手前が選ばれれば通る）
- `WEND` は書いた位置で組になる `WHILE` に戻ります（GW-BASIC は「いちばん最近に実行した `WHILE`」に戻るので、内側のループを `GOTO` で抜けると外側の `WEND` が内側に戻ってしまう）。そのため `GOTO` で `WHILE` を抜けても大丈夫です。逆に、`WHILE` を通らずに `GOTO` でループの中に飛び込むと `?WEND WITHOUT WHILE` になります
- `ELSE` `WHILE` `WEND` `ELSEIF` `SUB` `CALL` `LOCAL` `EXIT` はキーワードなので変数名には使えません（後期版で増えたキーワード）。`CATALOG` `LOAD` も同じです（本物では DOS が行を横取りするので BASIC のキーワードではない）
- ディスクのファイル名は英数字だけで、`HOME` のようなキーワードと同じ名前や `$` で終わる名前は付けられません（本物の DOS 3.3 は空白や記号も使える）。`"HOME"` とクォートすれば読めます。`CATALOG` の容量（セクタ数）はそれらしく計算した値です
- `CALL` は `SUB` を呼ぶ文です。本物の `CALL -936` のような機械語の呼び出しはまだなく、`CALL` の後ろが名前でなければ `?SYNTAX ERROR` です
- `HPLOT` は指定した色がそのまま出ます（本物は点の位置が偶数列か奇数列かで色が変わり、紫と緑は隣り合えない）。色にじみはあとでシェーダーでそれらしく出す予定です。`HCOLOR` は電源を入れたとき 3（白）です（本物は決まっていない）。エラーや `INPUT` で TEXT が自動で出るのも Applesoft にない動きです（本物は全画面グラフィックのままだと何も見えない）。`HGR2`（2 枚目の画面）はありません
- 混合モード（`HGR` の後）の下 4 行には、テキスト画面のいちばん下の 4 行ではなく、カーソルのある行までの最後の 4 行を出します（本物はテキスト画面の 21〜24 行目がそのまま見えるので、`HOME` の後などカーソルが上にあると打った文字が見えない）
- `SHOW` は Applesoft にない命令で、画面を重ねて出すのは `/\/` だけの機能です。`TEXT` `HGR` `HCOLOR` `HPLOT` `SHOW` はキーワードなので変数名や `SUB` の名前には使えません
- `NOT` は比較より弱く結びつきます。`IF NOT X = 5` は `NOT (X = 5)` と読みます（本物は `(NOT X) = 5`）。そのため `PRINT NOT 1 + 1` は本物だと 1、Marmelo だと 0 です

中身は `js/basic/` にあり、字句解析（lexer）→ 構文解析（parser）→ 実行機械（machine）に分かれています。
画面に何を出すか（グラフィックの点とレイヤーの重ね方）は `js/video.js` が持ち、ブラウザへの描き方は `js/main.js` が受け持ちます。
実行機械は画面を持たず、`step(n)` で少しずつ進むので、無限ループでも画面は固まりません。

## テスト

```sh
node --test
```
