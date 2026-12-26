export type ToolCategory = 'generate' | 'code' | 'encode' | 'convert';

export interface Tool {
  slug: string;
  name: string;
  description: string;
  category: ToolCategory;
  /** 並び替え用の読み仮名（ひらがな）。全体（index「すべて」/ about）＋ category 内の表示順を五十音順に駆動する */
  yomi: string;
}

// ソース上は追加順のまま（可読性維持）。表示順は末尾で yomi 五十音順にソートして export する
const toolEntries: Tool[] = [
  {
    slug: 'hash-calculator',
    name: 'ハッシュ生成',
    description:
      'テキストやファイルのSHA-256・SHA-384・SHA-512・SHA-1・MD5をブラウザ内で一度に計算します',
    category: 'generate',
    yomi: 'はっしゅせいせい',
  },
  {
    slug: 'webauthn-decoder',
    name: 'WebAuthn レスポンス解析',
    description: '登録・認証レスポンスをブラウザ内で解析します',
    category: 'encode',
    yomi: 'うぇぶおーすえぬれすぽんすかいせき',
  },
  {
    slug: 'passkey-diagnostics',
    name: 'パスキー環境診断',
    description: '登録・ログインせずに端末とブラウザのパスキー対応を確認します',
    category: 'convert',
    yomi: 'ぱすきーかんきょうしんだん',
  },
  {
    slug: 'mcp-config-inspector',
    name: 'MCP 設定リスクインスペクタ',
    description: 'MCP設定JSONの起動方法と接続先をブラウザ内で確認します',
    category: 'convert',
    yomi: 'えむしーぴーせっていりすくいんすぺくた',
  },
  {
    slug: 'url-encode',
    name: 'URLエンコード/デコード',
    description: 'テキストとURLエンコード形式を相互変換します',
    category: 'encode',
    yomi: 'ゆーあーるえるえんこーど',
  },
  {
    slug: 'jwt-decoder',
    name: 'JWTデコーダー',
    description: 'JWTのHeader・Payload・署名を表示し、キーを入力すると署名を検証します',
    category: 'encode',
    yomi: 'じょっとでこーだー',
  },
  {
    slug: 'jwt-generator',
    name: 'JWT生成',
    description:
      'Header・PayloadのJSONとキーからJWTを生成します。HS/RS/ES署名に対応。キーはブラウザ外に送信しません',
    category: 'generate',
    yomi: 'じょっとせいせい',
  },
  {
    slug: 'ulid-generator',
    name: 'ULID生成',
    description: 'ULIDを一括生成します。タイムスタンプ表示付き',
    category: 'generate',
    yomi: 'ゆーえるあいでぃーせいせい',
  },
  {
    slug: 'uuid-v7',
    name: 'UUID 生成',
    description: 'UUID v4 / v7を一括生成します。v7はタイムスタンプ・フィールド分解表示付き',
    category: 'generate',
    yomi: 'ゆーゆーあいでぃーせいせい',
  },
  {
    slug: 'dummy-text',
    name: 'ダミーテキスト生成',
    description: '文字種と文字数を指定してダミーテキストを生成します',
    category: 'generate',
    yomi: 'だみーてきすとせいせい',
  },
  {
    slug: 'qr-code',
    name: 'QRコード生成',
    description: 'テキスト/URLからQRコード画像を生成します',
    category: 'code',
    yomi: 'きゅーあーるこーどせいせい',
  },
  {
    slug: 'jan-code',
    name: 'JANコード生成',
    description: '12桁からチェックディジットを計算してバーコードを生成します',
    category: 'code',
    yomi: 'じゃんこーどせいせい',
  },
  {
    slug: 'gs1-databar',
    name: 'GS1 DataBar 生成',
    description: 'GTIN-14からGS1 DataBar Limited合成シンボルを生成します',
    category: 'code',
    yomi: 'じーえすわんでーたばーせいせい',
  },
  {
    slug: 'base64',
    name: 'Base64 エンコード/デコード',
    description:
      'テキスト・ファイルと Base64 を相互変換します。標準・URL-safe・Data URI に対応し、バイナリは 16 進表示・保存できます',
    category: 'encode',
    yomi: 'べーすろくじゅうよんえんこーど',
  },
  {
    slug: 'json-xml',
    name: 'JSON / XML 変換',
    description: 'JSONとXMLを相互変換します。ルートタグは root 固定',
    category: 'convert',
    yomi: 'じぇいそんえっくすえむえるへんかん',
  },
  {
    slug: 'json-csv',
    name: 'JSON / CSV 変換',
    description: 'JSONとCSVを相互変換します。ネストオブジェクトはドット記法でフラット化',
    category: 'convert',
    yomi: 'じぇいそんしーえすぶいへんかん',
  },
  {
    slug: 'encoding-converter',
    name: '文字コード判定・変換',
    description:
      'ファイルやテキストの文字コードを自動判定し、UTF-8・Shift_JIS・EUC-JP 等へ変換します',
    category: 'convert',
    yomi: 'もじこーどはんていへんかん',
  },
  {
    slug: 'qr-ticket',
    name: 'QRチケット',
    description: 'ECDSA署名付きQRチケットを生成し、公開鍵でオフライン検証します',
    category: 'code',
    yomi: 'きゅーあーるちけっと',
  },
  {
    slug: 'config-converter',
    name: '設定ファイル相互変換',
    description: 'YAML・JSON・TOML・.env を相互変換します。コメント保持・JSON Schema 検証対応',
    category: 'convert',
    yomi: 'せっていふぁいるそうごへんかん',
  },
  {
    slug: 'qr-reader',
    name: 'QRリーダー',
    description: 'カメラまたは画像ファイルからQRコードを読み取り、テキストを表示します',
    category: 'code',
    yomi: 'きゅーあーるりーだー',
  },
  {
    slug: 'char-count',
    name: '文字カウント',
    description:
      '文字数・エンコーディング互換性・行数・SNS文字数制限・原稿枚数を集計します。絵文字のDBエラー予測に対応',
    category: 'convert',
    yomi: 'もじかうんと',
  },
  {
    slug: 'totp-hotp',
    name: 'TOTP/HOTP ジェネレータ',
    description:
      'TOTP（RFC 6238）・HOTP（RFC 4226）のワンタイムコードを生成・検証します。シークレット鍵はブラウザ外に送信しません',
    category: 'generate',
    yomi: 'てぃーおーてぃーぴーじぇねれーた',
  },
  {
    slug: 'sql-formatter',
    name: 'SQL整形・パラメータ埋め込み',
    description:
      '汚いSQLを方言別に整形し、プレースホルダ（? / $n / :name）にJSONパラメータを埋め込みます。MySQL / PostgreSQL / SQLite / SQL Server 対応',
    category: 'convert',
    yomi: 'えすきゅーえるせいけい',
  },
  {
    slug: 'regex-visualizer',
    name: '正規表現ビジュアライザ＆ReDoS検出',
    description:
      '正規表現を構造ツリー・鉄道図で可視化し、ReDoS 脆弱性を検出。テスト文字列に対するマッチ箇所のハイライトとキャプチャグループ表示も行います',
    category: 'convert',
    yomi: 'せいきひょうげんびじゅあらいざ',
  },
  {
    slug: 'json-diff',
    name: 'JSON差分比較',
    description:
      '2つのJSONをブラウザ内で比較し、追加・削除・変更をパス付きで表示します。大きな数値も丸めません',
    category: 'convert',
    yomi: 'じぇいそんさぶんひかく',
  },
  {
    slug: 'json-formatter',
    name: 'JSON整形・ビューア',
    description:
      'JSONを整形・最小化し、折りたたみツリーで閲覧します。構文エラーは行・列付きで表示。大きな数値の精度も保持し、データはブラウザ外に送信しません',
    category: 'convert',
    yomi: 'じぇいそんせいけい',
  },
  {
    slug: 'cidr-calculator',
    name: 'CIDR/サブネット計算機',
    description: 'ネットワーク情報・サブネット分割・重複検出を計算します。IPv4/IPv6 対応',
    category: 'convert',
    yomi: 'しーあいでぃーあーるさぶねっとけいさんき',
  },
  {
    slug: 'secret-scrubber',
    name: 'シークレットスクラバー',
    description:
      'ログ・コード・設定からAPIキー・トークン・メール・IP等の機密情報を検出して一括マスク。同一値は同一プレースホルダに置換',
    category: 'convert',
    yomi: 'しーくれっとすくらばー',
  },
  {
    slug: 'clipboard-inspector',
    name: 'クリップボードインスペクタ',
    description:
      '貼り付け・ドラッグ&ドロップしたデータの全 MIME フレーバー（テキスト・HTML・画像・ファイル）と中身を可視化します。HTML はサニタイズ後プレビュー付き',
    category: 'convert',
    yomi: 'くりっぷぼーどいんすぺくた',
  },
  {
    slug: 'dsn-builder',
    name: 'DSN/接続文字列ビルダ',
    description:
      '接続文字列（DSN）をフォームとURIで双方向編集します。パスワードをマスクした共有用URIも生成。PostgreSQL / MySQL / MongoDB / Redis / AMQP 対応（PostgreSQL・MySQL は JDBC URL も対応）',
    category: 'convert',
    yomi: 'でぃーえすえぬせつぞくもじれつびるだ',
  },
  {
    slug: 'cert-decoder',
    name: 'SSL/TLS証明書デコーダ',
    description:
      'PEM/DER/PKCS#7 の証明書を解析し、Subject/SAN/有効期限/署名アルゴリズム/SCT を表示します。チェーンの署名検証にも対応。データはブラウザ外に送信しません',
    category: 'encode',
    yomi: 'えすえすえるてぃーえるえすしょうめいしょでこーだ',
  },
  {
    slug: 'key-converter',
    name: '鍵フォーマット変換',
    description:
      'RSA / ECDSA の公開鍵・秘密鍵を PEM / DER / JWK 形式で相互変換します。形式と鍵種別を自動判定。全処理ブラウザ内完結で秘密鍵も外部送信しません',
    category: 'convert',
    yomi: 'かぎふぉーまっとへんかん',
  },
  {
    slug: 'har-viewer',
    name: 'HARビューア＆サニタイザ',
    description:
      'HARファイルを一覧・詳細表示し、Cookie・認証ヘッダ・トークン類を自動redactした共有用HARを出力します。ファイルはブラウザ外に送信しません',
    category: 'convert',
    yomi: 'えいちえーあーるびゅーあ',
  },
  {
    slug: 'csr-generator',
    name: 'CSR・鍵ペアジェネレータ',
    description:
      'RSA / ECDSA の鍵ペアを生成し PKCS#10 CSR（証明書署名要求）を出力します。既存 CSR の Subject/SAN/署名検証にも対応。秘密鍵はブラウザ外に送信しません',
    category: 'generate',
    yomi: 'しーえすあーるかぎぺあじぇねれーた',
  },
  {
    slug: 'markdown-editor',
    name: 'markdownエディタ',
    description:
      'markdownをリアルタイムにHTMLプレビューします。GFM（表・取り消し線・コードブロック）対応。HTMLコピー・.mdダウンロード対応',
    category: 'convert',
    yomi: 'まーくだうんえでぃた',
  },
  {
    slug: 'contrast-matrix',
    name: 'コントラスト比マトリクス',
    description:
      '任意の N 色の全組合せ（N×N）のコントラスト比を一覧表示します。WCAG 2.x の AA/AAA 合否と APCA Lc を併記。計算はブラウザ内で完結します',
    category: 'convert',
    yomi: 'こんとらすとひまとりくす',
  },
  {
    slug: 'dummy-personal-data',
    name: '日本語ダミー個人データ生成',
    description:
      '日本人の氏名（漢字＋フリガナ整合）・住所・電話番号・生年月日などの架空個人データを一括生成し CSV/JSON で出力します',
    category: 'generate',
    yomi: 'にほんごだみーこじんでーたせいせい',
  },
  {
    slug: 'ddl-er-diagram',
    name: 'DDL → ER図ジェネレータ',
    description:
      'CREATE TABLE 文（MySQL / PostgreSQL）から ER 図を描画します。外部キーからリレーション線を自動生成し、Mermaid コード・SVG・PNG で出力。データはブラウザ外に送信しません',
    category: 'convert',
    yomi: 'でぃーでぃーえるいーあーるずせいせい',
  },
  {
    slug: 'saml-decoder',
    name: 'SAMLデコーダ',
    description:
      'SSO の SAMLResponse / AuthnRequest を base64・deflate 自動判定でデコードし、Assertion の内容と Status・有効期限・Audience の定番チェックを表示します。データはブラウザ外に送信しません',
    category: 'encode',
    yomi: 'さむるでこーだ',
  },
];

// 表示順は yomi（読み仮名）の五十音順。category 内 filter でも相対順序が保たれる
export const tools: Tool[] = [...toolEntries].sort((a, b) => a.yomi.localeCompare(b.yomi, 'ja'));

export const categoryLabel: Record<ToolCategory, string> = {
  generate: '生成',
  code: 'コード・バーコード',
  encode: 'エンコード・デコード',
  convert: '変換・解析',
};

export const categories: ToolCategory[] = ['generate', 'code', 'encode', 'convert'];

/**
 * 関連ツールのまとまり（docs/decisions.md [210]）。同じまとまりのツールを、各ツールページの末尾に
 * 「関連ツール」として出す。1 つのツールが複数のまとまりに入ってよい。表示はまとまりの順、
 * まとまりの中は書いた順で、重複を除いて先頭から `MAX_RELATED_TOOLS` 件まで。
 * どのまとまりにも入らないツールには表示しない。
 */
export const relatedToolGroups: readonly (readonly string[])[] = [
  // 証明書・鍵
  ['cert-decoder', 'key-converter', 'csr-generator'],
  // SAML の署名検証・復号には証明書と鍵を扱う
  ['saml-decoder', 'cert-decoder', 'key-converter'],
  // JWT
  ['jwt-decoder', 'jwt-generator'],
  // SSO の調査（SAML と OIDC の ID トークン）
  ['saml-decoder', 'jwt-decoder'],
  // パスキー
  ['webauthn-decoder', 'passkey-diagnostics'],
  // QR・バーコード
  ['qr-code', 'qr-reader', 'qr-ticket', 'jan-code', 'gs1-databar'],
  // 2 段階認証の QR
  ['totp-hotp', 'qr-reader', 'qr-code'],
  // JSON・設定ファイル
  ['json-formatter', 'json-diff', 'json-csv', 'json-xml', 'config-converter'],
  // エンコード
  ['base64', 'url-encode', 'encoding-converter'],
  // バイナリの扱い（ファイルのハッシュと Base64 化）
  ['hash-calculator', 'base64'],
  // 文字数・バイト数と文字コード
  ['char-count', 'encoding-converter'],
  // ID
  ['ulid-generator', 'uuid-v7'],
  // ダミーデータ・テキスト
  ['dummy-text', 'dummy-personal-data'],
  ['markdown-editor', 'char-count'],
  // データベース
  ['sql-formatter', 'ddl-er-diagram', 'dsn-builder'],
  // 共有前の確認（秘密情報・個人情報）
  ['secret-scrubber', 'har-viewer', 'clipboard-inspector', 'mcp-config-inspector'],
];

export const MAX_RELATED_TOOLS = 5;

/** ツールページの末尾に出す関連ツール（自分自身は含めない） */
export function getRelatedTools(slug: string): Tool[] {
  const slugs: string[] = [];
  for (const group of relatedToolGroups) {
    if (!group.includes(slug)) continue;
    for (const other of group) {
      if (other !== slug && !slugs.includes(other)) slugs.push(other);
    }
  }
  return slugs
    .slice(0, MAX_RELATED_TOOLS)
    .map((s) => tools.find((t) => t.slug === s))
    .filter((t): t is Tool => t !== undefined);
}
