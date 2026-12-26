import { useState } from 'react';
import { ToggleGroup } from '@/components/ui/ToggleGroup';
import { InputField } from '@/components/ui/InputField';
import { OutputField } from '@/components/ui/OutputField';
import { ClearButton } from '@/components/ui/ClearButton';
import { DownloadButton } from '@/components/ui/DownloadButton';
import { jsonToCsv, csvToJson, withUtf8Bom } from '@/utils/json-csv';
import { downloadText } from '@/utils/download';
import { useCodec } from '@/hooks/useCodec';
import { useTextFileInput } from '@/hooks/useTextFileInput';
import { TextFileButton } from '@/components/ui/TextFileButton';
import { TextFileDropZone } from '@/components/ui/TextFileDropZone';

type Mode = 'json2csv' | 'csv2json';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** 拡張子から変換の向きを決める（判別できなければ null で今のモードのまま） */
function modeFromFileName(name: string): Mode | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.csv')) return 'csv2json';
  if (lower.endsWith('.json')) return 'json2csv';
  return null;
}

const SAMPLE: Record<Mode, string> = {
  json2csv: JSON.stringify(
    [
      { id: 1, name: '山田太郎', address: { city: '東京', zip: '100-0001' } },
      { id: 2, name: '鈴木花子', address: { city: '大阪', zip: '530-0001' } },
    ],
    null,
    2
  ),
  csv2json: `id,name,address.city,address.zip
1,山田太郎,東京,100-0001
2,鈴木花子,大阪,530-0001`,
};

export function JsonCsvTool() {
  const [mode, setMode] = useState<Mode>('json2csv');

  const { input, setInput, output, error, isPending, reset } = useCodec(
    (text) => (mode === 'json2csv' ? jsonToCsv(text) : csvToJson(text)),
    [mode]
  );

  const file = useTextFileInput({
    maxBytes: MAX_FILE_BYTES,
    onLoad: (text, loaded) => {
      const next = modeFromFileName(loaded.name);
      setInput(text);
      if (next && next !== mode) {
        setMode(next);
        return `変換モードを${next === 'csv2json' ? 'CSV → JSON' : 'JSON → CSV'}に切り替えました。`;
      }
    },
  });

  const editInput = (value: string) => {
    file.cancel();
    setInput(value);
  };

  const handleModeChange = (next: Mode) => {
    file.cancel();
    setMode(next);
    reset();
  };

  const handleClear = () => {
    file.cancel();
    reset();
  };

  const handleDownloadJson = () => {
    if (!output) return;
    downloadText(output, 'output.json', 'application/json');
  };

  const handleDownloadCsv = () => {
    // ボタン側でも `disabled={!output}` で防御しているが念のため二重防御
    if (!output) return;
    // Excel で日本語が文字化けしないよう、保存するファイルだけ BOM 付きにする
    downloadText(withUtf8Bom(output), 'output.csv', 'text/csv');
  };

  const downloadButton =
    mode === 'json2csv' ? (
      <DownloadButton
        onClick={handleDownloadCsv}
        label="CSVダウンロード"
        variant="secondary"
        disabled={isPending || !output}
      />
    ) : (
      <DownloadButton
        onClick={handleDownloadJson}
        label="JSONダウンロード"
        variant="secondary"
        disabled={isPending || !output}
      />
    );

  return (
    <div className="space-y-6">
      {/* モード切替 */}
      <ToggleGroup
        options={[
          { value: 'json2csv', label: 'JSON → CSV' },
          { value: 'csv2json', label: 'CSV → JSON' },
        ]}
        value={mode}
        onChange={handleModeChange}
        ariaLabel="変換モード"
      />

      {/* 入力・出力（PC横並び・モバイル縦並び） */}
      <div className="flex flex-col md:flex-row gap-4 items-start">
        <div className="w-full md:flex-1 min-w-0">
          <TextFileDropZone file={file}>
            <InputField
              id="json-csv-input"
              label="入力"
              value={input}
              onChange={editInput}
              placeholder={
                mode === 'json2csv' ? '[{"id": 1, "name": "example"}]' : 'id,name\n1,example'
              }
              multiline
              rows={16}
              error={file.error || error || undefined}
              hint="ファイルを開く・ドラッグ&ドロップでも入力できます（UTF-8、5 MB まで）。拡張子が .csv / .json なら変換モードも切り替えます"
              headerRight={
                <TextFileButton file={file} accept=".json,.csv,application/json,text/csv" />
              }
              onSampleClick={() => editInput(SAMPLE[mode])}
              mono
              resize
            />
          </TextFileDropZone>
        </div>

        <div className="w-full md:flex-1 min-w-0">
          <OutputField
            id="json-csv-output"
            label="出力"
            value={output}
            rows={16}
            ariaLabel="変換結果"
            rightSlot={downloadButton}
          />
        </div>
      </div>

      {/* アクション */}
      <div className="flex justify-end gap-2">
        <ClearButton onClick={handleClear} />
      </div>
    </div>
  );
}
