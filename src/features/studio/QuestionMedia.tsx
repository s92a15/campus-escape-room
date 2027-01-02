import { useState, type Dispatch, type SetStateAction } from 'react';
import { Download, Link2, Trash2, Upload } from 'lucide-react';
import { stageLabel } from '../../lib/blueprint';
import { buildPropImagePrompt, downloadBlob, generateId } from '../../lib/gameLogic';
import { errorMessage, useAction } from '../../lib/useAction';
import { backend } from '../../services/backend';
import type { GameBlueprint, MediaAttachment, PropAsset, StageBlueprint } from '../../types/domain';

export type LinkInputs = { linkTitle?: string; linkUrl?: string };

interface QuestionMediaProps {
  blueprint: GameBlueprint;
  stage: StageBlueprint;
  setBlueprint: Dispatch<SetStateAction<GameBlueprint>>;
  manual?: boolean;
  propPrompt: string;
  inputs: LinkInputs;
  onInputs: (patch: LinkInputs) => void;
}

function ImagePreview({ url, title }: { url: string; title: string }) {
  const [error, setError] = useState('');
  const { pending, run } = useAction(() => setError('無法下載圖片，請檢查連線後重試。'));
  const download = () => run(async () => {
    setError('');
    const response = await fetch(url);
    if (!response.ok) throw new Error();
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') || !blob.size) throw new Error();
    const extension = blob.type.split('/')[1].split(/[+;]/)[0].replace(/^jpeg$/, 'jpg');
    const filename = title.replace(/\.(png|jpe?g|webp|gif|svg|avif)$/i, '');
    downloadBlob(`${filename}.${extension}`, blob);
  });

  return <figure className="question-image">
    <img src={url} alt={title}/>
    <figcaption className="question-row">
      <span>{title}</span>
      <button type="button" className="question-action" aria-label={`下載圖片 ${title}`} disabled={pending} onClick={download}>
        <Download size={16}/>{pending ? '下載中…' : '下載圖片'}
      </button>
    </figcaption>
    {error && <p role="alert">{error}</p>}
  </figure>;
}

function printableImage(blueprint: GameBlueprint, stage: StageBlueprint, title: string, promptZh: string): PropAsset {
  const poster = {
    id: generateId('prop'), blueprintId: blueprint.id, stageId: stage.id, title, promptZh,
    usageType: 'PRINTABLE_POSTER', textOverlayMode: 'NO_TEXT', aspectRatio: '3:4',
    clueSpec: [stage.questionContent || stageLabel(stage)], status: 'PROMPT_ONLY',
    printNote: `建議彩印 A4 直式 1 張，張貼於：${stage.locationNote || '關卡現場'}`,
  } satisfies Omit<PropAsset, 'promptEn' | 'negativePrompt'>;
  return { ...poster, ...buildPropImagePrompt(poster, blueprint) };
}

type UploadTarget = 'image' | 'file' | 'poster' | PropAsset;

type RemovedMedia = { kind: 'poster'; item: PropAsset; index: number }
  | { kind: 'attachment'; item: MediaAttachment; index: number; linked?: PropAsset };

function restoreAt<Item>(items: Item[], index: number, item: Item) {
  return [...items.slice(0, index), item, ...items.slice(index)];
}

export function QuestionMedia({ blueprint, stage, setBlueprint, manual, propPrompt, inputs, onInputs }: QuestionMediaProps) {
  const { linkTitle = '', linkUrl = '' } = inputs;
  const [error, setError] = useState('');
  const [removed, setRemoved] = useState<RemovedMedia>();
  const { pending, run } = useAction(failure => setError(errorMessage(failure)));
  const stageProps = blueprint.props.filter(prop => prop.stageId === stage.id);
  const pendingPosters = stageProps.filter(prop => prop.usageType === 'PRINTABLE_POSTER' && !prop.fileUrl);

  function changeMedia(update: (items: MediaAttachment[]) => MediaAttachment[], updateProps?: (items: PropAsset[]) => PropAsset[]) {
    setBlueprint(current => {
      if (current.id !== blueprint.id || !current.stages.some(item => item.id === stage.id)) return current;
      return {
        ...current, props: updateProps ? updateProps(current.props) : current.props,
        stages: current.stages.map(item => item.id !== stage.id ? item : { ...item, mediaAttachments: update(item.mediaAttachments) }),
      };
    });
  }

  function upload(file: File, target: UploadTarget) {
    void run(async () => {
      setError('');
      const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('audio/') ? 'audio'
        : file.type === 'application/pdf' ? 'pdf' : null;
      if (!file.size || !type || (target !== 'file' && type !== 'image')) {
        throw new Error(target === 'file' ? '請選擇非空白的圖片、音訊或 PDF 檔。' : '請選擇非空白的圖片檔。');
      }
      const prop = target === 'poster' ? printableImage(blueprint, stage, file.name, propPrompt)
        : typeof target === 'object' ? target : undefined;
      const folder = `${prop ? 'props' : 'clues'}/${blueprint.id}/${stage.id}`;
      const url = await backend.uploadMediaFile(file, folder);
      if (!url) throw new Error('檔案未上傳，請重試。');
      const attachment = { id: prop?.id ?? generateId('att'), type, title: file.name, url } satisfies MediaAttachment;
      if (!prop) {
        changeMedia(items => [...items, attachment]);
        return;
      }
      const uploaded = { fileUrl: url, status: 'UPLOADED' } satisfies Partial<PropAsset>;
      if (removed?.kind === 'attachment' && removed.linked?.id === prop.id) setRemoved(undefined);
      changeMedia(items => {
        if (prop.usageType !== 'DIGITAL_CLUE') return items;
        const previous = items.find(item => item.id === prop.id) ?? items.find(item => item.url === prop.fileUrl);
        return previous ? items.map(item => item === previous ? attachment : item) : [...items, attachment];
      }, props => target === 'poster' ? [...props, { ...prop, ...uploaded }]
        : props.map(item => item.id === prop.id && item.stageId === stage.id ? { ...item, ...uploaded } : item));
    });
  }

  function remove(entry: RemovedMedia) {
    setRemoved(entry);
    if (entry.kind === 'poster') {
      changeMedia(items => items, props => props.filter(prop => prop.id !== entry.item.id));
    } else {
      changeMedia(items => items.filter(item => item.id !== entry.item.id), props => props.map(prop =>
        prop.id === entry.linked?.id ? { ...prop, fileUrl: undefined, status: 'PROMPT_ONLY' } : prop));
    }
  }

  function restore() {
    if (!removed) return;
    if (removed.kind === 'poster') {
      changeMedia(items => items, props => restoreAt(props, removed.index, removed.item));
    } else {
      changeMedia(items => restoreAt(items, removed.index, removed.item), props => props.map(prop =>
        prop.id === removed.linked?.id ? { ...prop, fileUrl: removed.item.url, status: removed.linked.status } : prop));
    }
    setRemoved(undefined);
  }

  function uploadControl(label: string, target: UploadTarget) {
    return <label className="btn-outline question-upload">
      <Upload size={16}/>{label}
      <input type="file" className="sr-only" disabled={pending} aria-label={label}
        accept={target === 'file' ? 'image/*,audio/*,application/pdf' : 'image/*'}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) upload(file, target);
        }}/>
    </label>;
  }

  function addLink() {
    const url = linkUrl.trim();
    if (!url) return;
    const link = { id: generateId('att'), type: 'link', title: linkTitle.trim() || url, url } satisfies MediaAttachment;
    changeMedia(items => [...items, link]);
    onInputs({ linkTitle: '', linkUrl: '' });
  }

  return <section className="question-step" aria-labelledby="upload-heading">
    <h2 id="upload-heading">{!manual && <span>3</span>}上傳圖片</h2>
    <p className="question-note">儲存位置：{blueprint.title.trim() || '未命名劇本'} ／ 第 {stage.orderIndex + 1} 關{stage.title.trim() && `・${stage.title}`}。上傳後請按「儲存」。</p>
    <p>關卡圖會顯示在玩家題目中，道具圖則收進 A4 列印包。</p>
    <div className="flex flex-wrap gap-2">
      {uploadControl('上傳關卡圖片', 'image')}
      {pendingPosters.length <= 1 && uploadControl('上傳道具圖片', pendingPosters[0] ?? 'poster')}
    </div>
    {pendingPosters.length > 1 && <p className="question-note">有多張道具待上傳，請在對應的道具旁選擇「上傳成品圖片」。</p>}
    {pending && <p role="status">上傳中…</p>}
    {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
    {removed && <div role="status" className="question-row">
      已移除「{removed.item.title}」
      <button type="button" className="question-action" disabled={pending} onClick={restore}>復原移除</button>
    </div>}
    {stageProps.map(prop => <div key={prop.id} className="media-item">
      <div className="question-row">
        <strong>{prop.usageType === 'PRINTABLE_POSTER' ? '列印道具' : prop.usageType === 'BADGE' ? '徽章' : '題目附圖'} · {prop.title}</strong>
        {uploadControl(prop.fileUrl ? '更換成品圖片' : '上傳成品圖片', prop)}
      </div>
      {prop.fileUrl && (prop.usageType !== 'DIGITAL_CLUE' || !stage.mediaAttachments.some(item => item.url === prop.fileUrl)) &&
        <ImagePreview url={prop.fileUrl} title={prop.title}/>}
      {prop.usageType === 'PRINTABLE_POSTER' && <button type="button" className="question-action" disabled={pending}
        aria-label={`移除道具 ${prop.title}`} onClick={() => remove({ kind: 'poster', item: prop, index: blueprint.props.indexOf(prop) })}>
        <Trash2 size={16}/>移除道具
      </button>}
    </div>)}
    <div className="question-row">
      <h3 className="font-semibold">線索附件（{stage.mediaAttachments.length}）</h3>
      {uploadControl('上傳檔案', 'file')}
    </div>
    {stage.mediaAttachments.map((item, index) => <div className="media-item" key={item.id}>
      {item.type === 'image' ? <ImagePreview url={item.url} title={item.title}/> : <span>{item.title}</span>}
      <button type="button" className="question-action" disabled={pending} aria-label={`移除附件 ${item.title}`}
        onClick={() => remove({ kind: 'attachment', item, index,
          linked: stageProps.find(prop => prop.usageType === 'DIGITAL_CLUE' && prop.fileUrl === item.url) })}>
        <Trash2 size={16}/>移除
      </button>
    </div>)}
    <div className="flex flex-wrap gap-2">
      <input type="text" className="field-input flex-1 min-w-[120px]" placeholder="連結名稱（例：校史館導覽影片）" aria-label="連結名稱"
        value={linkTitle} onChange={event => onInputs({ linkTitle: event.target.value })}/>
      <input type="url" className="field-input flex-1 min-w-[160px]" placeholder="https://..." aria-label="連結網址"
        value={linkUrl} onChange={event => onInputs({ linkUrl: event.target.value })}/>
      <button type="button" className="btn-outline" disabled={!linkUrl.trim()} onClick={addLink}><Link2 size={16}/>新增連結</button>
    </div>
  </section>;
}
