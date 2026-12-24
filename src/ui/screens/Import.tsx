// 단어 파일 가져오기: 읽는 중, 미리 보기, 저장 후. [가져오기]를 누르기 전에는 저장하지 않는다.
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import type { Lang } from '../../engine/index.ts';
import type { ImportResult, PackReport } from '../../store/index.ts';
import { StoreError } from '../../store/index.ts';
import { fetchGlyphs, type Glyphs } from '../../pwa.ts';
import { useApp, useAppState } from '../app.ts';
import { num, titleTag } from '../format.ts';
import { DROPS, glyphsOfEntries, glyphsOfPacks, groupPacks, previewOf, PROBLEM, SHEET_KIND, troubleOf, type Opened, type Preview } from '../imports.ts';
import { Fact, Facts } from '../parts/Facts.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';

type Props = { file: Opened; onClose: () => void; /** 다른 파일 선택. 누름 안에서 부른다 */ onPick: () => void; onNewDeck: (lang: Lang) => void };
type Phase =
  | { at: 'reading' }
  | { at: 'trouble'; text: string; details: string[] }
  | { at: 'preview' | 'done'; preview: Preview; trouble?: string };

/** 긴 일을 시작하기 전에 화면이 먼저 그려질 틈 */
const painted = () => new Promise((done) => { setTimeout(done, 40); });

export function Import({ file, onClose, onPick, onNewDeck }: Props) {
  const app = useApp();
  const [phase, setPhase] = useState<Phase>({ at: 'reading' });
  const [isSaving, setSaving] = useState(false);
  useEffect(() => {
    let here = true;
    const show = (next: Phase) => { if (here) setPhase(next); };
    void painted().then(() => previewOf(app.library, file)).then((preview) => show({ at: 'preview', preview }), (error: unknown) => show({ at: 'trouble', ...troubleOf(error) }));
    return () => { here = false; };
  }, [app, file]);

  const save = async (preview: Preview) => {
    setSaving(true);
    await painted();
    try {
      await (preview.kind === 'lib' ? app.importLib(preview.file, file.bytes.length, preview.sha256) : app.importRows(preview.plans));
      setPhase({ at: 'done', preview });
    } catch (error) {
      setPhase({ at: 'preview', preview, trouble: error instanceof StoreError && error.code === 'full' ? '저장 공간 부족 · 바뀐 것 없음' : '저장 안 됨 · 바뀐 것 없음' });
    }
    setSaving(false);
  };

  const top = <TopBar leave={{ label: '설정으로', icon: 'back', onPress: onClose }}><p className="step-title">가져오기</p></TopBar>;
  const name = phase.at !== 'reading' && phase.at !== 'trouble' && phase.preview.kind === 'lib' ? phase.preview.file.name : file.name;
  const fresh = phase.at === 'preview' ? phase.preview.added + phase.preview.changed : 0;

  return (
    <Frame
      step={`import:${phase.at}`} className="frame-import" top={top}
      foot={
        phase.at === 'trouble' ? <Button label="다른 파일 선택" size="lg" variant="primary" width="100%" onClick={onPick} />
          : phase.at === 'preview' ? (
            <Button
              label={fresh ? `가져오기 ${num(fresh)}` : phase.preview.gone ? '가져오기' : '새로운 것 없음'} size="lg" variant="primary" width="100%" isLoading={isSaving} isDisabled={!fresh && !phase.preview.gone}
              onClick={() => { void save(phase.preview); }}
            />
          ) : phase.at === 'done' && (
            <div className="foot-stack">
              <Button label="덱 만들기" size="lg" variant="primary" width="100%" onClick={() => onNewDeck(phase.preview.langs[0]!)} />
              <Button label="닫기" size="md" variant="ghost" width="100%" onClick={onClose} />
            </div>
          )
      }
    >
      <Title key={phase.at}>{phase.at === 'done' ? '가져오기 완료' : <span className="import-name" data-learn>{name}</span>}</Title>
      {phase.at === 'reading' && <p className="import-wait" role="status"><Spinner size="md" /> 파일 읽는 중</p>}
      {phase.at === 'trouble' && (
        <div className="import-trouble" role="alert">
          <p><b>{phase.text}</b></p>
          <p className="note">바뀐 것 없음</p>
          {phase.details.slice(0, 3).map((d) => <p key={d} className="packs-error" data-learn>{d}</p>)}
        </div>
      )}
      {phase.at === 'preview' && <><p className="import-said" role="alert">{phase.trouble}</p><Counted preview={phase.preview} /></>}
      {phase.at === 'done' && (
        <Facts>
          <Fact name="자료실" value={num(phase.preview.total)} />
          <Fact name="표현장" value="만난 후 표시" />
          <GlyphFact needs={() => glyphsOfEntries(phase.preview.kind === 'lib' ? phase.preview.file.entries : phase.preview.plans.flatMap((p) => p.entries))} />
        </Facts>
      )}
    </Frame>
  );
}

/** 새 글자의 글꼴을 미리 받는 줄. 중국어 글자가 없으면 나오지 않는다 */
export function GlyphFact({ needs }: { needs: () => Glyphs }) {
  const [glyphs] = useState(needs);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const isOn = glyphs[400] !== '' || glyphs[700] !== '';
  const load = () => {
    setState('loading');
    void fetchGlyphs(glyphs).then((missing) => setState(missing ? 'missing' : 'ready'));
  };
  useEffect(() => { if (isOn) load(); }, []);
  if (!isOn) return null;
  return (
    <Fact
      name="중국어 글꼴"
      value={<span role="status">{state === 'loading' ? '받는 중' : state === 'ready' ? '저장' : <span className="deck-held">통신 없음<Button label="다시 받기" variant="secondary" size="sm" onClick={load} /></span>}</span>}
    />
  );
}

function Counted({ preview: p }: { preview: Preview }) {
  const drops = p.kind === 'table' ? p.problems.filter((x) => DROPS.has(x.kind)) : [];
  const weak = p.kind === 'table' ? p.problems.filter((x) => !DROPS.has(x.kind)) : [];
  return (
    <>
      <Facts>
        <Fact name="새로" value={num(p.added)} />
        {p.changed > 0 && <Fact name="바뀜" value={num(p.changed)} />}
        {p.have > 0 && <Fact name="이미 있음" value={num(p.have)} />}
        {p.gone > 0 && <Fact name="파일에 없어 지움" value={num(p.gone)} />}
      </Facts>
      {p.kind === 'lib' ? (
        <Facts>
          <Fact name="덱에 쓸 수 있음" value={num(p.usable)} />
          <Fact name="검색에만 나옴" value={num(p.rows - p.usable)} />
        </Facts>
      ) : (
        <>
          <section className="import-part">
            <h2 className="label">시트</h2>
            <Facts>
              {p.sheets.map((s) => <Fact key={s.name} name={<><span data-learn>{s.name}</span>{s.kind !== 'skip' && <small>{SHEET_KIND[s.kind]}</small>}</>} value={s.kind === 'skip' ? '제외' : num(s.rows)} />)}
            </Facts>
          </section>
          {drops.length > 0 && (
            <section className="import-part">
              <h2 className="label">빠지는 줄</h2>
              <Facts>{drops.map((x) => <Fact key={x.kind} name={PROBLEM[x.kind]} value={num(x.n)} />)}</Facts>
            </section>
          )}
          {weak.length > 0 && (
            <section className="import-part">
              <h2 className="label">쓰지 않는 예문</h2>
              <Facts>{weak.map((x) => <Fact key={x.kind} name={PROBLEM[x.kind]} value={num(x.n)} />)}</Facts>
            </section>
          )}
        </>
      )}
    </>
  );
}

const PACK_RESULT: Record<PackReport['result'], string> = { added: '추가', replaced: '새 버전으로 교체', same: '이미 있음', older: '이전 버전 · 넣지 않음', failed: '검사 미통과 · 넣지 않음' };

const ERRORS_SHOWN = 3;
/** 이보다 많으면 묶음마다 한 줄씩 늘어놓지 않는다 */
const PACKS_SHOWN = 6;

/** 묶음마다의 결과 */
export function PackReports({ result }: { result: Extract<ImportResult, { ok: true }> }) {
  const { snapshot } = useAppState();
  const { bad, groups } = useMemo(() => groupPacks(result.packs, snapshot.packs), [result, snapshot.packs]);
  const fresh = useMemo(() => new Set(result.packs.filter((p) => p.result === 'added' || p.result === 'replaced').map((p) => p.id)), [result]);
  const isShort = result.packs.length <= PACKS_SHOWN;
  return (
    <>
      <ul className="packs">
        {(isShort ? result.packs : bad).map((p, i) => (
          <li key={p.id ?? i} data-result={p.result}>
            <p><span className="packs-title" lang={titleTag(p.title ?? '')} data-learn>{p.title ?? '제목 없음'}</span><b>{PACK_RESULT[p.result]}</b></p>
            {p.errors.slice(0, ERRORS_SHOWN).map((e, n) => <p key={n} className="packs-error">{e.where} · {e.message} ({e.rule})</p>)}
            {p.errors.length > ERRORS_SHOWN && <p className="packs-error">외 {p.errors.length - ERRORS_SHOWN}건</p>}
          </li>
        ))}
        {!isShort && groups.map((g) => (
          <li key={`${g.result}:${g.name}`} data-result={g.result}>
            <p><span className="packs-title" data-learn>{g.name}</span><b>{PACK_RESULT[g.result]} {g.list.length}편</b></p>
            {g.lessons && <p className="packs-error">{g.lessons}</p>}
          </li>
        ))}
      </ul>
      {fresh.size > 0 && <Facts><GlyphFact needs={() => glyphsOfPacks(snapshot.packs.filter((p) => fresh.has(p.id)))} /></Facts>}
    </>
  );
}
