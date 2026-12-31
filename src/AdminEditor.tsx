import { useCallback, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi as api, type DraftsResponse } from "./adminDrafts";
import { Editor } from "./Editor";
import {
  PRESET_STAGES, TILE, diffCells, presetDraftWarnings, presetStage,
  presetToCustomData, validateCustomStage,
  type CustomStageData, type PresetStageId,
} from "./stages";
import {
  BOSS_DEFAULTS, BOSS_FIELDS, BOSS_META, bossChangedKeys,
  bossPlacementWarnings, effectiveBossParams,
  type BossKind, type BossParams,
} from "./bossParams";

// Admin editor for the preset stages. A saved draft IS the main
// game: App reads the drafts at startup / stage select and plays
// them in place of the shipped presets (presetStageWithDraft), so
// saving reflects immediately with no chat report; discarding a
// draft restores the shipped layout / boss numbers.
//
// Standalone edition: this file IS in the repository, but the
// default build (the one committed for GitHub Pages) defines
// __SENGOKU_ADMIN__ as false and App gates every reference to this
// component behind it, so the bundler eliminates this whole module
// from assets/game.js -- the Pages build has no admin code and no
// entry UI. Preset-stage editing is done in the Muse Space (where
// draft writes are owner-only on the server); `bun run build:admin`
// produces a local admin-enabled build whose drafts live in
// localStorage via adminDrafts.ts.
const STAGE_IDS: PresetStageId[] = ["stage1", "stage2", "stage3", "stage4", "stage5"];
const BOSS_KINDS: BossKind[] = ["hanzo", "daimyo"];
const BOSS_FOR_STAGE: Partial<Record<PresetStageId, BossKind>> = {
  stage3: "hanzo",
  stage5: "daimyo",
};

type Drafts = DraftsResponse;
type View =
  | { kind: "home" }
  | { kind: "stage"; stageId: PresetStageId }
  | { kind: "boss"; bossKind: BossKind };

interface AdminEditorProps {
  onBack: () => void;
  onTestPlay: (
    stageId: PresetStageId,
    data: CustomStageData,
    bossParams: BossParams | null,
  ) => void;
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleString("ja-JP", {
    year: "numeric", month: "numeric", day: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export function AdminEditor({ onBack, onTestPlay }: AdminEditorProps) {
  const [view, setView] = useState<View>({ kind: "home" });
  const [message, setMessage] = useState("");
  const [confirmDiscardStage, setConfirmDiscardStage] = useState<PresetStageId | null>(null);
  const [confirmDiscardBoss, setConfirmDiscardBoss] = useState<BossKind | null>(null);
  const [confirmImport, setConfirmImport] = useState(false);
  const [jsonText, setJsonText] = useState("");

  const queryClient = useQueryClient();
  const drafts = useQuery({
    queryKey: ["presetDrafts"],
    queryFn: () => api.getPresetDrafts({}),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const stageDraft = useCallback(
    (stageId: PresetStageId) => drafts.data?.stages.find((s) => s.stageId === stageId),
    [drafts.data],
  );
  const bossDraft = useCallback(
    (kind: BossKind) => drafts.data?.bosses.find((b) => b.kind === kind),
    [drafts.data],
  );
  const bossParamsFor = useCallback(
    (stageId: PresetStageId): BossParams | null => {
      const kind = BOSS_FOR_STAGE[stageId];
      if (!kind) return null;
      return effectiveBossParams(kind, bossDraft(kind)?.params);
    },
    [bossDraft],
  );
  const stageDataFor = useCallback(
    (stageId: PresetStageId): CustomStageData => {
      const draft = stageDraft(stageId);
      if (draft) {
        return {
          name: draft.name, theme: draft.theme,
          widthTiles: draft.widthTiles, cells: draft.cells,
        };
      }
      return presetToCustomData(presetStage(stageId));
    },
    [stageDraft],
  );

  const applyDrafts = useCallback((data: Drafts) => {
    queryClient.setQueryData(["presetDrafts"], data);
  }, [queryClient]);

  const discardStage = useMutation({
    mutationFn: (stageId: PresetStageId) => api.deletePresetDraft({ stageId }),
    onSuccess: (data) => {
      applyDrafts(data);
      setConfirmDiscardStage(null);
      setMessage("ステージ下書きを破棄しました（本編は元の配置に戻りました）");
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "破棄に失敗しました"),
  });
  const discardBoss = useMutation({
    mutationFn: (kind: BossKind) => api.deleteBossDraft({ kind }),
    onSuccess: (data) => {
      applyDrafts(data);
      setConfirmDiscardBoss(null);
      setMessage("ボス下書きを破棄しました（本編は元の数値に戻りました）");
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "破棄に失敗しました"),
  });
  const importDrafts = useMutation({
    mutationFn: (args: Parameters<typeof api.replacePresetDrafts>[0]) =>
      api.replacePresetDrafts(args),
    onSuccess: (data) => {
      applyDrafts(data);
      setConfirmImport(false);
      setMessage("JSONを読み込み、下書きを置き換えました（本編に反映されます）");
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "読み込みに失敗しました"),
  });

  const buildExportJson = useCallback((): string => {
    const stages = STAGE_IDS.map((stageId) => {
      const original = presetStage(stageId);
      const originalData = presetToCustomData(original);
      const draft = stageDraft(stageId);
      const data = stageDataFor(stageId);
      const validation = validateCustomStage(data);
      return {
        stageId,
        name: data.name,
        originalName: original.name,
        theme: data.theme,
        originalTheme: original.theme,
        widthTiles: data.widthTiles,
        originalWidthTiles: original.widthTiles,
        hasDraft: Boolean(draft),
        updatedAt: draft ? new Date(draft.updatedAt).toISOString() : null,
        goalKind: original.goalKind ?? "open",
        boss: original.boss
          ? {
              kind: original.boss.kind ?? "daimyo",
              name: original.boss.name,
              spawnTileX: original.boss.x / TILE,
              arenaLeftTile: original.boss.arenaLeft / TILE,
              arenaRightTile: original.boss.arenaRight / TILE,
              intro: original.boss.intro ?? null,
            }
          : null,
        // Original dynamic-platform ranges/speeds: the editor grid
        // only stores falling/moving cells, so reflection needs these.
        originalPlatforms: original.platforms ?? [],
        cells: data.cells,
        diffFromOriginal: diffCells(originalData.cells, data.cells),
        validationErrors: validation.errors,
        validationWarnings: [
          ...validation.warnings,
          ...presetDraftWarnings(original, data),
        ],
      };
    });
    const bosses = BOSS_KINDS.map((kind) => {
      const draft = bossDraft(kind);
      const params = effectiveBossParams(kind, draft?.params);
      return {
        kind,
        name: BOSS_META[kind].name,
        stageId: BOSS_META[kind].stageId,
        hasDraft: Boolean(draft),
        updatedAt: draft ? new Date(draft.updatedAt).toISOString() : null,
        params,
        changed: bossChangedKeys(kind, params).map((key) => ({
          key,
          label: BOSS_FIELDS[kind].find((f) => f.key === key)?.label ?? key,
          from: BOSS_DEFAULTS[kind][key],
          to: params[key],
        })),
      };
    });
    return JSON.stringify(
      {
        format: "sengoku-preset-draft",
        version: 1,
        exportedAt: new Date().toISOString(),
        note: "既存ステージ編集の下書き。保存済み下書きはそのまま本編としてプレイされる（破棄すると元の本編配置に戻る）。cellsはエディタのマス目形式（背景/地形/敵/アイテムのレイヤー、キーは\"x,y\"、出現棘の長さ・周期はcells.spikeSettingsに棘ごとの設定として入ります。設定なしは長さ3マス・周期2.4秒）。本編配置からの変換はマス目への近似で、diffFromOriginalが本編配置（変換後）との差分。",
        stages,
        bosses,
      },
      null,
      2,
    );
  }, [stageDraft, bossDraft, stageDataFor]);

  const exportToTextarea = () => {
    setJsonText(buildExportJson());
    setMessage("JSONを書き出しました。下の欄からコピー、またはダウンロードできます");
  };
  const copyJson = async () => {
    const text = jsonText || buildExportJson();
    if (!jsonText) setJsonText(text);
    try {
      await navigator.clipboard.writeText(text);
      setMessage("JSONをコピーしました");
    } catch {
      setMessage("コピーできませんでした。下の欄のJSONを手動で選択してコピーしてください");
    }
  };
  const downloadJson = () => {
    const text = jsonText || buildExportJson();
    if (!jsonText) setJsonText(text);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sengoku-preset-drafts.json";
    a.click();
    URL.revokeObjectURL(url);
    setMessage("JSONファイルをダウンロードしました");
  };
  const parseImport = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      setMessage("JSONとして読み取れませんでした。貼り付け内容を確認してください");
      return null;
    }
    const obj = parsed as { format?: string; stages?: unknown; bosses?: unknown };
    if (!obj || obj.format !== "sengoku-preset-draft" || !Array.isArray(obj.stages)) {
      setMessage("この画面の書き出しJSON（format: sengoku-preset-draft）ではありません");
      return null;
    }
    const stages = (obj.stages as Record<string, unknown>[])
      .filter((s) => s.hasDraft !== false && STAGE_IDS.includes(s.stageId as PresetStageId))
      .map((s) => ({
        stageId: s.stageId as PresetStageId,
        name: String(s.name ?? ""),
        theme: s.theme as CustomStageData["theme"],
        widthTiles: Number(s.widthTiles),
        cells: s.cells as CustomStageData["cells"],
      }));
    const bosses = (Array.isArray(obj.bosses) ? obj.bosses as Record<string, unknown>[] : [])
      .filter((b) => b.hasDraft !== false && BOSS_KINDS.includes(b.kind as BossKind))
      .map((b) => ({
        kind: b.kind as BossKind,
        params: (b.params ?? {}) as BossParams,
      }));
    return { stages, bosses };
  };

  if (view.kind === "stage") {
    const stageId = view.stageId;
    const original = presetStage(stageId);
    return (
      <StageDraftEditor
        key={stageId}
        stageId={stageId}
        initial={stageDataFor(stageId)}
        hasDraft={Boolean(stageDraft(stageId))}
        onBack={() => setView({ kind: "home" })}
        onSaved={applyDrafts}
        onTestPlay={(data) => onTestPlay(stageId, data, bossParamsFor(stageId))}
        originalName={stageDraft(stageId)?.name ?? original.name}
      />
    );
  }

  if (view.kind === "boss") {
    const kind = view.bossKind;
    const meta = BOSS_META[kind];
    const original = presetStage(meta.stageId);
    return (
      <BossDraftEditor
        key={kind}
        kind={kind}
        initialParams={effectiveBossParams(kind, bossDraft(kind)?.params)}
        hasDraft={Boolean(bossDraft(kind))}
        updatedAt={bossDraft(kind)?.updatedAt}
        widthTiles={stageDataFor(meta.stageId).widthTiles}
        goalTileX={original.goalX / TILE}
        onBack={() => setView({ kind: "home" })}
        onSaved={applyDrafts}
        onTestPlay={(params) =>
          onTestPlay(meta.stageId, stageDataFor(meta.stageId), params)}
      />
    );
  }

  return (
    <div className="h-dvh overflow-y-auto bg-[#141d33] text-[#f5efe0]">
      <div className="mx-auto w-full max-w-3xl px-3 pb-10 pt-4 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onBack}
            className="rounded-lg bg-white/10 px-3 py-2 text-sm font-bold ring-1 ring-white/25 active:scale-95">
            ← ステージ選択へ
          </button>
          <h2 className="font-serif text-xl font-bold">既存ステージ編集</h2>
          <span className="rounded-full bg-[#4a3808] px-3 py-1 text-[11px] font-bold text-[#ffd75e] ring-1 ring-[#ffd75e]/40">
            保存すると本編に反映
          </span>
        </div>
        <p className="mt-3 rounded-xl bg-white/5 px-3.5 py-3 text-xs leading-relaxed text-white/75 ring-1 ring-white/10">
          ここで編集して保存した内容は、そのまま本編のステージとして
          プレイされます。ステージ名・背景（種別）の
          変更も反映されます。下書きを破棄すると、元の本編配置・ボス数値に戻ります。
          テストプレイでは未保存の編集も試せます（記録・小判には影響しません）。
          <br />
          下書きが無いステージは、本編の配置をマス目（エディタ形式）に変換して
          表示するため、細かい位置は近似になっています（地面の高さ、動く床の
          移動量など）。そのまま保存すると、近似された配置が本編になります。
        </p>
        {message && (
          <p className="mt-3 rounded-lg bg-[#2e6b46]/30 px-3 py-2 text-xs font-bold text-[#a8e6c3] ring-1 ring-[#2e6b46]" aria-live="polite">
            {message}
          </p>
        )}
        {drafts.isLoading && <p className="mt-4 text-sm text-white/60">下書きを読み込み中…</p>}
        {drafts.isError && (
          <p className="mt-4 rounded-lg bg-[#fdecea] px-3 py-2 text-xs font-bold text-[#a93226]">
            下書きの読み込みに失敗しました。開き直すと再読み込みします。
          </p>
        )}
        {drafts.data && !drafts.data.isOwner && (
          <p className="mt-4 rounded-lg bg-[#4a3808]/60 px-3 py-2 text-xs font-bold text-[#ffd75e] ring-1 ring-[#ffd75e]/40">
            編集内容の保存・破棄は所有者のみできます（閲覧とテストプレイは可能です）。
          </p>
        )}

        <h3 className="mt-6 font-serif text-base font-bold">ステージ（地形・敵・アイテム配置）</h3>
        <ul className="mt-2 space-y-2">
          {PRESET_STAGES.map((stage, i) => {
            const stageId = STAGE_IDS[i]!;
            const draft = stageDraft(stageId);
            return (
              <li key={stageId}
                className="flex flex-wrap items-center gap-2 rounded-xl bg-white/5 px-3.5 py-3 ring-1 ring-white/10">
                <div className="min-w-0 w-full sm:w-auto sm:flex-1">
                  <p className="font-serif text-sm font-bold">{draft?.name ?? stage.name}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-white/60">
                    幅{draft?.widthTiles ?? stage.widthTiles}マス・敵{draft
                      ? Object.values(draft.cells.enemy).filter((k) =>
                          k !== "start" && k !== "goal").length
                      : stage.spawns.length}体
                    {stage.boss ? `＋${stage.boss.name}` : ""}
                    {stage.goalKind === "gate" ? "・全敵撃破で門が開く" : ""}
                  </p>
                  <p className={`mt-1 text-[11px] font-bold ${draft ? "text-[#ffd75e]" : "text-white/45"}`}>
                    {draft
                      ? `編集反映中（下書きあり）・${fmtDate(draft.updatedAt)} 保存`
                      : "下書きなし（元の本編配置）"}
                  </p>
                </div>
                {confirmDiscardStage === stageId ? (
                  <>
                    <span className="text-xs font-bold text-[#ff9d8a]">下書きを破棄しますか?</span>
                    <button type="button" disabled={discardStage.isPending}
                      onClick={() => discardStage.mutate(stageId)}
                      className="rounded-lg bg-[#c0392b] px-3 py-2 text-xs font-bold text-white active:scale-95 disabled:opacity-50">
                      破棄する
                    </button>
                    <button type="button" onClick={() => setConfirmDiscardStage(null)}
                      className="rounded-lg bg-white/10 px-3 py-2 text-xs font-bold ring-1 ring-white/25 active:scale-95">
                      やめる
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => setView({ kind: "stage", stageId })}
                      aria-label={`${stage.name}を編集`}
                      className="rounded-lg bg-[#c0392b] px-4 py-2 text-sm font-bold text-white shadow active:scale-95">
                      編集する
                    </button>
                    <button type="button"
                      onClick={() => onTestPlay(stageId, stageDataFor(stageId), bossParamsFor(stageId))}
                      aria-label={`${stage.name}の下書きをテストプレイ`}
                      className="rounded-lg bg-[#2e6b46] px-3 py-2 text-sm font-bold text-white active:scale-95">
                      ▶ テスト
                    </button>
                    {draft && (
                      <button type="button" onClick={() => setConfirmDiscardStage(stageId)}
                        aria-label={`${stage.name}の下書きを破棄`}
                        className="rounded-lg bg-white/10 px-3 py-2 text-sm font-bold text-[#ff9d8a] ring-1 ring-white/25 active:scale-95">
                        下書き破棄
                      </button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>

        <h3 className="mt-6 font-serif text-base font-bold">ボス（数値パラメータ）</h3>
        <ul className="mt-2 space-y-2">
          {BOSS_KINDS.map((kind) => {
            const meta = BOSS_META[kind];
            const draft = bossDraft(kind);
            const changed = bossChangedKeys(
              kind, effectiveBossParams(kind, draft?.params)).length;
            return (
              <li key={kind}
                className="flex flex-wrap items-center gap-2 rounded-xl bg-white/5 px-3.5 py-3 ring-1 ring-white/10">
                <div className="min-w-0 w-full sm:w-auto sm:flex-1">
                  <p className="font-serif text-sm font-bold">{meta.name}</p>
                  <p className="mt-0.5 text-[11px] text-white/60">{meta.stageLabel}</p>
                  <p className={`mt-1 text-[11px] font-bold ${draft ? "text-[#ffd75e]" : "text-white/45"}`}>
                    {draft
                      ? `編集反映中（下書きあり）・${fmtDate(draft.updatedAt)} 保存・初期値から${changed}項目変更`
                      : "下書きなし（元の本編数値）"}
                  </p>
                </div>
                {confirmDiscardBoss === kind ? (
                  <>
                    <span className="text-xs font-bold text-[#ff9d8a]">下書きを破棄しますか?</span>
                    <button type="button" disabled={discardBoss.isPending}
                      onClick={() => discardBoss.mutate(kind)}
                      className="rounded-lg bg-[#c0392b] px-3 py-2 text-xs font-bold text-white active:scale-95 disabled:opacity-50">
                      破棄する
                    </button>
                    <button type="button" onClick={() => setConfirmDiscardBoss(null)}
                      className="rounded-lg bg-white/10 px-3 py-2 text-xs font-bold ring-1 ring-white/25 active:scale-95">
                      やめる
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => setView({ kind: "boss", bossKind: kind })}
                      aria-label={`${meta.name}の数値を編集`}
                      className="rounded-lg bg-[#c0392b] px-4 py-2 text-sm font-bold text-white shadow active:scale-95">
                      数値を編集
                    </button>
                    {draft && (
                      <button type="button" onClick={() => setConfirmDiscardBoss(kind)}
                        aria-label={`${meta.name}の下書きを破棄`}
                        className="rounded-lg bg-white/10 px-3 py-2 text-sm font-bold text-[#ff9d8a] ring-1 ring-white/25 active:scale-95">
                        下書き破棄
                      </button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>

        <h3 className="mt-6 font-serif text-base font-bold">JSON書き出し／読み込み</h3>
        <p className="mt-1 text-[11px] leading-relaxed text-white/60">
          全ステージ＋ボスの下書きをまとめたJSONです。バックアップや
          受け渡しに使えます。読み込みは現在の下書きを置き換え、
          その内容が本編に反映されます。
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={exportToTextarea}
            className="rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-bold text-white ring-1 ring-white/25 active:scale-95">
            JSONを書き出す
          </button>
          <button type="button" onClick={copyJson}
            className="rounded-lg bg-white/10 px-4 py-2 text-sm font-bold ring-1 ring-white/25 active:scale-95">
            コピー
          </button>
          <button type="button" onClick={downloadJson}
            className="rounded-lg bg-white/10 px-4 py-2 text-sm font-bold ring-1 ring-white/25 active:scale-95">
            ダウンロード
          </button>
          {confirmImport ? (
            <>
              <span className="self-center text-xs font-bold text-[#ff9d8a]">
                現在の下書きを置き換えますか?
              </span>
              <button type="button" disabled={importDrafts.isPending}
                onClick={() => {
                  const args = parseImport();
                  if (args) importDrafts.mutate(args);
                  else setConfirmImport(false);
                }}
                className="rounded-lg bg-[#c0392b] px-4 py-2 text-sm font-bold text-white active:scale-95 disabled:opacity-50">
                置き換える
              </button>
              <button type="button" onClick={() => setConfirmImport(false)}
                className="rounded-lg bg-white/10 px-4 py-2 text-sm font-bold ring-1 ring-white/25 active:scale-95">
                やめる
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmImport(true)}
              className="rounded-lg bg-white/10 px-4 py-2 text-sm font-bold ring-1 ring-white/25 active:scale-95">
              JSONを読み込む
            </button>
          )}
        </div>
        <textarea
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          aria-label="下書きJSON（書き出し結果／読み込み貼り付け欄）"
          placeholder="「JSONを書き出す」でここに表示されます。読み込む場合はJSONを貼り付けて「JSONを読み込む」を押してください"
          rows={8}
          className="mt-2 w-full rounded-xl bg-black/40 px-3 py-2 font-mono text-[11px] leading-relaxed text-white/85 ring-1 ring-white/15 outline-none placeholder:text-white/35"
        />
        <p className="mt-4 text-[11px] leading-relaxed text-white/45">
          下書きの保存・破棄・読み込みは
          記録・ステージ解放・所持小判・カスタムステージ・音量設定には影響しません。
        </p>
      </div>
    </div>
  );
}

function StageDraftEditor({
  stageId, initial, hasDraft, originalName, onBack, onSaved, onTestPlay,
}: {
  stageId: PresetStageId;
  initial: CustomStageData;
  hasDraft: boolean;
  originalName: string;
  onBack: () => void;
  onSaved: (data: Drafts) => void;
  onTestPlay: (data: CustomStageData) => void;
}) {
  const original = useMemo(() => presetStage(stageId), [stageId]);
  const extraWarnings = useCallback(
    (data: CustomStageData) => presetDraftWarnings(original, data),
    [original],
  );
  return (
    <Editor
      initial={initial}
      title={`${originalName} 編集`}
      banner={`${hasDraft ? "保存済み下書きを編集中（本編に反映中）" : "元の本編配置をマス目に変換（近似）して編集中"}。保存するとそのまま本編に反映されます。下書きを破棄すると元の本編配置に戻ります。`}
      saveLabel="下書き保存"
      savedMessage="保存しました（本編に反映されます）"
      onBack={onBack}
      onSave={async (data) => {
        const res = await api.savePresetDraft({ stageId, ...data });
        onSaved(res);
      }}
      extraWarnings={extraWarnings}
      onTestPlay={(data) => onTestPlay(data)}
    />
  );
}

function BossDraftEditor({
  kind, initialParams, hasDraft, updatedAt, widthTiles, goalTileX,
  onBack, onSaved, onTestPlay,
}: {
  kind: BossKind;
  initialParams: BossParams;
  hasDraft: boolean;
  updatedAt?: number;
  widthTiles: number;
  goalTileX: number;
  onBack: () => void;
  onSaved: (data: Drafts) => void;
  onTestPlay: (params: BossParams) => void;
}) {
  const meta = BOSS_META[kind];
  const [params, setParams] = useState<BossParams>(initialParams);
  const [savedParams, setSavedParams] = useState<BossParams>(initialParams);
  const [message, setMessage] = useState("");
  const dirty = BOSS_FIELDS[kind].some((f) => params[f.key] !== savedParams[f.key]);
  const changed = bossChangedKeys(kind, params);
  const warnings = bossPlacementWarnings(kind, params, widthTiles, goalTileX);
  const groups = useMemo(() => {
    const out: { group: string; fields: typeof BOSS_FIELDS[BossKind] }[] = [];
    for (const f of BOSS_FIELDS[kind]) {
      const g = out.find((x) => x.group === f.group);
      if (g) g.fields.push(f);
      else out.push({ group: f.group, fields: [f] });
    }
    return out;
  }, [kind]);

  const save = useMutation({
    mutationFn: () => api.saveBossDraft({ kind, params }),
    onSuccess: (data) => {
      onSaved(data);
      setSavedParams(params);
      setMessage("保存しました（本編に反映されます）");
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "保存に失敗しました"),
  });

  return (
    <div className="h-dvh overflow-y-auto bg-[#141d33] text-[#f5efe0]">
      <div className="mx-auto w-full max-w-3xl px-3 pb-10 pt-4 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onBack}
            className="rounded-lg bg-white/10 px-3 py-2 text-sm font-bold ring-1 ring-white/25 active:scale-95">
            ← 管理画面へ
          </button>
          <h2 className="font-serif text-xl font-bold">{meta.name} 数値編集</h2>
          <span className="rounded-full bg-[#4a3808] px-3 py-1 text-[11px] font-bold text-[#ffd75e] ring-1 ring-[#ffd75e]/40">
            保存すると本編に反映
          </span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-white/70">
          {meta.stageLabel}のボスです。初期値は元の本編の数値です。
          保存するとその数値が本編に反映され、下書きを破棄すると元の数値に戻ります。
          {hasDraft && updatedAt
            ? `保存済み下書き（${fmtDate(updatedAt)}）を開いています。`
            : "下書きはまだありません。"}
          テストプレイでは編集中の数値（未保存でも可）で戦えます。

        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={save.isPending}
            onClick={() => save.mutate()}
            className="rounded-xl bg-[#2e6b46] px-5 py-2.5 font-bold text-white shadow active:scale-95 disabled:opacity-50">
            {save.isPending ? "保存中…" : "下書き保存"}
          </button>
          <button type="button" onClick={() => onTestPlay(params)}
            aria-label={`${meta.name}の下書き数値でテストプレイ`}
            className="rounded-xl bg-[#c0392b] px-5 py-2.5 font-bold text-white shadow active:scale-95">
            ▶ テストプレイ
          </button>
          <button type="button"
            onClick={() => { setParams({ ...BOSS_DEFAULTS[kind] }); setMessage("初期値に戻しました（保存するまで下書きは変わりません）"); }}
            className="rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold ring-1 ring-white/25 active:scale-95">
            全て初期値に戻す
          </button>
        </div>
        {message && (
          <p className="mt-3 rounded-lg bg-[#2e6b46]/30 px-3 py-2 text-xs font-bold text-[#a8e6c3] ring-1 ring-[#2e6b46]" aria-live="polite">
            {message}
          </p>
        )}
        <p className="mt-2 text-[11px] font-bold text-white/60" aria-live="polite">
          初期値から{changed.length}項目変更
          {dirty ? "・未保存の変更があります" : ""}
        </p>
        {warnings.length > 0 && (
          <ul className="mt-2 space-y-1 rounded-xl bg-[#4a3808]/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#ffd75e] ring-1 ring-[#ffd75e]/40">
            {warnings.map((w) => <li key={w}>⚠ {w}</li>)}
          </ul>
        )}
        {groups.map(({ group, fields }) => (
          <section key={group} className="mt-5">
            <h3 className="font-serif text-base font-bold">{group}</h3>
            <div className="mt-2 space-y-2">
              {fields.map((f) => {
                const value = params[f.key] ?? BOSS_DEFAULTS[kind][f.key] ?? 0;
                const def = BOSS_DEFAULTS[kind][f.key] ?? 0;
                const isChanged = value !== def;
                return (
                  <div key={f.key}
                    className={`rounded-xl px-3.5 py-2.5 ring-1 ${isChanged ? "bg-[#4a3808]/40 ring-[#ffd75e]/50" : "bg-white/5 ring-white/10"}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 text-sm font-bold">
                        {f.label}
                        {isChanged && <span className="ml-2 text-[11px] text-[#ffd75e]">変更中</span>}
                      </span>
                      <span className="text-[11px] text-white/50">初期値 {def}{f.unit}</span>
                      <label className="flex items-center gap-1 text-xs text-white/70">
                        <input
                          type="number" value={value} min={f.min} max={f.max} step={f.step}
                          aria-label={`${f.label}の数値`}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v))
                              setParams((prev) => ({ ...prev, [f.key]: v }));
                          }}
                          onBlur={(e) => {
                            const v = Math.max(f.min, Math.min(f.max, Number(e.target.value) || def));
                            setParams((prev) => ({ ...prev, [f.key]: v }));
                          }}
                          className="w-24 rounded-lg bg-white/10 px-2 py-1.5 text-right text-sm font-bold tabular-nums text-white ring-1 ring-white/25 outline-none"
                        />
                        {f.unit}
                      </label>
                      {isChanged && (
                        <button type="button"
                          aria-label={`${f.label}を初期値に戻す`}
                          onClick={() => setParams((prev) => ({ ...prev, [f.key]: def }))}
                          className="rounded-md bg-white/10 px-2 py-1.5 text-[11px] font-bold ring-1 ring-white/25 active:scale-95">
                          初期値
                        </button>
                      )}
                    </div>
                    <input
                      type="range" value={value} min={f.min} max={f.max} step={f.step}
                      aria-label={`${f.label}のスライダー`}
                      onChange={(e) => setParams((prev) => ({ ...prev, [f.key]: Number(e.target.value) }))}
                      className="mt-1.5 w-full accent-[#c0392b]"
                    />
                    {f.hint && <p className="text-[11px] text-white/50">{f.hint}</p>}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
