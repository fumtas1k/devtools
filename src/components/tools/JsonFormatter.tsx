import { useState, useMemo, useEffect, useRef } from 'react';
import { InputField } from '@/components/ui/InputField';
import { OutputField } from '@/components/ui/OutputField';
import { ToggleGroup } from '@/components/ui/ToggleGroup';
import { ClearButton } from '@/components/ui/ClearButton';
import { DownloadButton } from '@/components/ui/DownloadButton';
import { JsonMaskControls } from '@/components/tools/JsonMaskControls';
import { JsonTreeResult } from '@/components/tools/JsonTreeResult';
import {
  processJson,
  runQuery,
  maskValue,
  generateTypeScript,
  type IndentStyle,
  type TreeNode,
  type MaskCategory,
} from '@/utils/json-formatter';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { downloadText } from '@/utils/download';
import { useCodecWithMeta } from '@/hooks/useCodec';
import { useTextFileInput } from '@/hooks/useTextFileInput';
import { TextFileButton } from '@/components/ui/TextFileButton';
import { TextFileDropZone } from '@/components/ui/TextFileDropZone';
import { useDynamicStyleSheet } from '@/hooks/useDynamicStyleSheet';

type Mode = 'format' | 'minify';
type View = 'text' | 'tree' | 'mask' | 'type';

interface Meta {
  makeTree: (() => TreeNode) | null;
  value: unknown;
}

// useCodecWithMeta は安定参照を推奨（空入力 / error 時にこの参照へリセットされる）。
const INITIAL_META: Meta = { makeTree: null, value: undefined };

const SAMPLE = `{
  "name": "東京タワー",
  "open": true,
  "height_m": 333,
  "id": 1234567890123456789,
  "tags": ["観光", "電波塔"],
  "location": { "lat": 35.6586, "lng": 139.7454 },
  "contact": { "email": "info@tokyo-tower.jp", "tel": "03-3433-5111" },
  "renovated": null
}`;

// 読み込めるファイルの上限。大きな JSON もツリーは仮想スクロールで扱える（ツリー構築の保留は下の閾値）。
const MAX_FILE_BYTES = 10 * 1024 * 1024;

// 整形済みテキストがこの長さ（文字数）を超えたら、ツリーの自動構築を保留する。
const TREE_GUARD_THRESHOLD = 500_000;

const ALL_CATEGORIES_ON: Record<MaskCategory, boolean> = {
  SECRET: true,
  EMAIL: true,
  JWT: true,
  IP: true,
  CREDIT_CARD: true,
  PHONE_JP: true,
};

export function JsonFormatter() {
  const [indent, setIndent] = useState<IndentStyle>('2');
  const [mode, setMode] = useState<Mode>('format');
  const [view, setView] = useState<View>('text');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const inputWrapperRef = useRef<HTMLDivElement>(null);
  const resultWrapperRef = useRef<HTMLDivElement>(null);
  const [inputHeight, setInputHeight] = useState<number | null>(null);
  const treeSizeClass = useDynamicStyleSheet((className) =>
    inputHeight === null
      ? ''
      : `@media (min-width: 48rem) { .${className} .json-tree-box { height: ${inputHeight}px; } }`
  );

  useEffect(() => {
    if (view !== 'tree') return;
    const textarea = inputWrapperRef.current?.querySelector('textarea');
    if (!textarea) return;
    const desktop = window.matchMedia('(min-width: 48rem)');
    const measure = () => {
      if (desktop.matches) {
        const height = textarea.getBoundingClientRect().height;
        if (height > 0) setInputHeight(height);
      }
    };
    measure();
    desktop.addEventListener('change', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(textarea, { box: 'border-box' });
    return () => {
      desktop.removeEventListener('change', measure);
      observer?.disconnect();
    };
  }, [view]);

  // ツリーの全展開/全折りたたみ。key を変えて再マウントすることで全行の
  // 開閉状態を defaultOpen にリセットする。
  const [treeOpen, setTreeOpen] = useState(true);
  const [treeKey, setTreeKey] = useState(0);

  const { input, setInput, output, error, isPending, reset, meta } = useCodecWithMeta<Meta>(
    (text) => {
      const result = processJson(text, { mode, indent });
      return { output: result.output, meta: { makeTree: result.makeTree, value: result.value } };
    },
    INITIAL_META,
    [mode, indent]
  );

  const file = useTextFileInput({ maxBytes: MAX_FILE_BYTES, onLoad: (text) => setInput(text) });
  const editInput = (value: string) => {
    file.cancel();
    setInput(value);
  };

  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 200);
  const queryActive = debouncedQuery.trim() !== '';

  // クエリは codec の外で評価（入力の debounce とは独立）。
  // 結果は JSON 文字列化して既存 processJson に通し、整形/ツリー経路を再利用する。
  const queryEval = useMemo(() => {
    if (!queryActive || meta.value === undefined) return null;
    const qr = runQuery(meta.value, debouncedQuery);
    if (!qr.ok)
      return {
        error: qr.error,
        output: '',
        makeTree: null as (() => TreeNode) | null,
        resultValue: undefined as unknown,
      };
    try {
      const resultText = JSON.stringify(qr.result) ?? 'null';
      const processed = processJson(resultText, { mode, indent });
      return {
        error: null as string | null,
        output: processed.output,
        makeTree: processed.makeTree as (() => TreeNode) | null,
        resultValue: qr.result as unknown,
      };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : 'クエリ結果の整形に失敗しました',
        output: '',
        makeTree: null as (() => TreeNode) | null,
        resultValue: undefined as unknown,
      };
    }
  }, [queryActive, meta.value, debouncedQuery, mode, indent]);

  const queryError = queryEval?.error ?? null;
  const displayOutput = queryActive ? (queryEval?.output ?? '') : output;

  const displayMakeTree = queryActive ? (queryEval?.makeTree ?? null) : meta.makeTree;

  // 大入力ガード: 整形済みテキストが閾値超のときは自動構築せず保留する。
  const [treeForced, setTreeForced] = useState(false);
  useEffect(() => {
    setTreeForced(false); // 入力が変わったら force を持ち越さない
  }, [displayOutput]);
  const treeTooLarge = displayOutput.length > TREE_GUARD_THRESHOLD && !treeForced;

  // ツリーは view==='tree' のときだけ構築（遅延）。深いネスト等は null フォールバック。
  const displayTree = useMemo<TreeNode | null>(() => {
    if (view !== 'tree' || treeTooLarge || !displayMakeTree) return null;
    try {
      return displayMakeTree();
    } catch {
      return null;
    }
  }, [view, treeTooLarge, displayMakeTree]);

  // 入力 JSON が不正な間（error あり）にクエリが入っていると評価できないため、
  // 結果欄を無言でブランクにせずクエリ欄で修正を案内する。それ以外は構文ヒント。
  const queryHint =
    error && queryActive
      ? '入力 JSON を修正するとクエリを実行できます。'
      : '空にすると全体を表示。JMESPath 構文（フィルタ・射影対応）。例: location.lat / items[?price > `1000`].name';

  const [maskEnabled, setMaskEnabled] = useState<Record<MaskCategory, boolean>>(ALL_CATEGORIES_ON);

  // マスク / 型生成の元値: クエリ有効なら抽出結果、無効なら入力全体。
  const baseValue = queryActive ? queryEval?.resultValue : meta.value;

  const maskEval = useMemo(() => {
    if (view !== 'mask' || baseValue === undefined) return null;
    const { masked, counts } = maskValue(baseValue, { enabled: maskEnabled });
    try {
      const processed = processJson(JSON.stringify(masked) ?? 'null', { mode, indent });
      return { output: processed.output, counts };
    } catch {
      return { output: '', counts };
    }
  }, [view, baseValue, maskEnabled, mode, indent]);

  const toggleCategory = (cat: MaskCategory) =>
    setMaskEnabled((prev) => ({ ...prev, [cat]: !prev[cat] }));

  const maskOutput = maskEval?.output ?? '';

  const typeOutput = useMemo(() => {
    if (view !== 'type' || baseValue === undefined) return '';
    try {
      return generateTypeScript(baseValue);
    } catch {
      return '';
    }
  }, [view, baseValue]);

  const effectiveOutput =
    view === 'type' ? typeOutput : view === 'mask' ? maskOutput : displayOutput;

  const handleClear = () => {
    file.cancel();
    reset();
    setQuery('');
    setView('text');
  };

  const handleDownload = () => {
    if (!effectiveOutput) return;
    if (view === 'type') {
      downloadText(effectiveOutput, 'types.ts', 'text/plain');
    } else {
      downloadText(effectiveOutput, 'data.json', 'application/json');
    }
  };

  const expandAll = () => {
    setTreeOpen(true);
    setTreeKey((k) => k + 1);
  };
  const collapseAll = () => {
    setTreeOpen(false);
    setTreeKey((k) => k + 1);
  };
  const focusRegion = (region: HTMLDivElement | null) => {
    region?.focus({ preventScroll: true });
    region?.scrollIntoView({ block: 'start' });
  };

  // 入力欄（InputField）と結果欄（OutputField / ツリー）はどちらも min-h-9 + mb-3 の
  // 単一行ヘッダを持たせ、入力前後で上端がずれない（がたつかない）ようにする。
  // 表示切替は上部オプション行に置く。ツリーの全展開/全折りたたみは結果ヘッダ内（結果ラベル右隣）に置く。
  const downloadButton = (
    <DownloadButton
      onClick={handleDownload}
      label="ダウンロード"
      variant="secondary"
      disabled={isPending || !effectiveOutput}
    />
  );
  const indentControl = (
    <>
      <span className="caption text-muted">インデント</span>
      <ToggleGroup
        options={[
          { value: '2', label: '2' },
          { value: '4', label: '4' },
          { value: 'tab', label: 'タブ' },
        ]}
        value={indent}
        onChange={setIndent}
        ariaLabel="インデント"
        size="sm"
        layout="wrap"
      />
    </>
  );

  return (
    <div className={`json-formatter-layout ${treeSizeClass}`}>
      {/* PC は従来の操作順、スマホは詳細設定を折りたたむ。 */}
      <div className="json-options">
        <div className="json-desktop-indent items-center gap-2">{indentControl}</div>
        <div className="json-option-mode">
          <ToggleGroup
            options={[
              { value: 'format', label: '整形' },
              { value: 'minify', label: '最小化' },
            ]}
            value={mode}
            onChange={setMode}
            ariaLabel="出力モード"
            size="sm"
            layout="wrap"
          />
        </div>
        <div className="json-option-view flex items-center gap-2">
          <span className="caption text-muted">表示</span>
          <ToggleGroup
            options={[
              { value: 'text', label: 'テキスト' },
              { value: 'tree', label: 'ツリー' },
              { value: 'mask', label: 'マスク' },
              { value: 'type', label: '型' },
            ]}
            value={view}
            onChange={setView}
            ariaLabel="表示形式"
            size="sm"
            layout="wrap"
          />
        </div>
        <div className="json-settings-toggle">
          <button
            type="button"
            className="btn-link-plain text-link-plain"
            aria-expanded={settingsOpen}
            aria-controls="json-formatter-settings"
            onClick={() => setSettingsOpen((open) => !open)}
          >
            <span aria-hidden="true">{settingsOpen ? '▾ ' : '▸ '}</span>
            詳細設定
          </button>
          {!settingsOpen && query.trim() && (
            <span className="caption text-muted" role="status">
              {queryError
                ? 'クエリエラー'
                : error
                  ? '入力エラーでクエリを実行できません'
                  : 'クエリ適用中'}
            </span>
          )}
        </div>
        <div
          id="json-formatter-settings"
          className={settingsOpen ? 'json-settings is-open' : 'json-settings'}
        >
          <div className="json-setting-indent items-center gap-2">{indentControl}</div>
          {/* クエリ欄（JMESPath） */}
          <div className="json-setting-query">
            <InputField
              id="json-formatter-query"
              label="クエリ (JMESPath)"
              value={query}
              onChange={setQuery}
              placeholder="例: location.lat ／ items[?price > `1000`].name"
              error={queryError || undefined}
              hint={queryHint}
              mono
            />
          </div>
        </div>
      </div>

      {/* マスク操作部（全幅）。結果カラム内に置くと入力欄と上端がずれるため、
          入力/結果行の上に出して両カラムの textarea 上端を揃える。 */}
      {view === 'mask' && (
        <JsonMaskControls
          counts={maskEval?.counts ?? null}
          enabled={maskEnabled}
          onToggle={toggleCategory}
        />
      )}

      {/* 入力・結果（PC 横並び・モバイル縦並び） */}
      <div className="flex flex-col md:flex-row gap-4 items-start">
        <div
          ref={inputWrapperRef}
          id="json-formatter-input-region"
          tabIndex={-1}
          className="w-full md:flex-1 min-w-0 json-focus-region"
        >
          <div className="json-mobile-navigation">
            <button
              type="button"
              className="btn-link-plain text-link-plain"
              onClick={() => focusRegion(resultWrapperRef.current)}
            >
              結果へ移動
            </button>
          </div>
          <TextFileDropZone file={file}>
            <InputField
              id="json-formatter-input"
              label="入力"
              value={input}
              onChange={editInput}
              placeholder='{"hello": "world"}'
              multiline
              rows={18}
              error={file.error || error || undefined}
              hint="ファイルを開く・ドラッグ&ドロップでも入力できます（UTF-8、10 MB まで）"
              headerRight={
                <TextFileButton file={file} accept=".json,.geojson,.har,application/json" />
              }
              onSampleClick={() => editInput(SAMPLE)}
              mono
              resize
            />
          </TextFileDropZone>
        </div>

        <div
          ref={resultWrapperRef}
          id="json-formatter-result-region"
          tabIndex={-1}
          className="json-result-region w-full md:flex-1 min-w-0 json-focus-region"
        >
          <div className="json-mobile-navigation">
            <button
              type="button"
              className="btn-link-plain text-link-plain"
              onClick={() => focusRegion(inputWrapperRef.current)}
            >
              入力へ戻る
            </button>
          </div>
          <div className="json-result-content">
            {view === 'mask' ? (
              <OutputField
                id="json-formatter-mask-output"
                label="結果（マスク済み）"
                value={effectiveOutput}
                rows={18}
                ariaLabel="マスク済み結果"
                rightSlot={downloadButton}
              />
            ) : view === 'type' ? (
              <OutputField
                id="json-formatter-type-output"
                label="結果（TypeScript）"
                value={effectiveOutput}
                rows={18}
                ariaLabel="生成された型"
                rightSlot={downloadButton}
              />
            ) : view === 'text' ? (
              <OutputField
                id="json-formatter-output"
                label="結果"
                value={displayOutput}
                rows={18}
                ariaLabel="整形結果"
                rightSlot={downloadButton}
              />
            ) : (
              // tree モードでは effectiveOutput === displayOutput。両結果パネルに
              // 一貫して effectiveOutput を渡し、prop の取り違えを防ぐ（レビュー #517）。
              <JsonTreeResult
                tree={displayTree}
                output={effectiveOutput}
                treeKey={treeKey}
                defaultOpen={treeOpen}
                rightSlot={downloadButton}
                tooLarge={treeTooLarge}
                onForceRender={() => setTreeForced(true)}
                onExpandAll={expandAll}
                onCollapseAll={collapseAll}
              />
            )}
          </div>
        </div>
      </div>

      {/* アクション */}
      <div className="flex justify-end gap-2">
        <ClearButton onClick={handleClear} />
      </div>
    </div>
  );
}
