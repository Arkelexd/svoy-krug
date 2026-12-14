import { useEffect, useRef, useState } from 'react';

export default function Media({ items, onReady }) {
  const [failed, setFailed] = useState({});
  const readiness = useRef({ pending: new Set(items.flatMap((c, i) => ['image', 'audio', 'video'].includes(c.type) ? [i] : [])), error: items.some(c => c.type === 'notice'), reported: null });
  function report() {
    const r = readiness.current;
    if (!r.pending.size && r.reported !== !r.error) { r.reported = !r.error; onReady?.(!r.error); }
  }
  useEffect(() => { report(); }, []);
  function complete(index, ok) { readiness.current.pending.delete(index); if (!ok) readiness.current.error = true; report(); }
  return <div className="question-content">{items.map((c, i) => {
    if (c.type === 'text') return <p key={i} className={c.placement === 'replic' ? 'oral-text' : ''}>{c.placement === 'replic' && <small>Только ведущему: </small>}{c.value}</p>;
    if (c.type === 'notice' || failed[i]) return <p className="media-notice" key={i}>{failed[i] ? 'Не удалось воспроизвести медиа. Проверьте формат файла.' : c.value}</p>;
    const onError = () => { setFailed(f => ({ ...f, [i]: true })); complete(i, false); };
    if (c.type === 'image') return <img key={i} src={c.src} alt="Изображение к вопросу" onLoad={() => complete(i, true)} onError={onError} />;
    if (c.type === 'audio') return <audio key={i} src={c.src} controls preload="auto" onLoadedData={() => complete(i, true)} onError={onError} />;
    if (c.type === 'video') return <video key={i} src={c.src} controls preload="auto" onLoadedData={() => complete(i, true)} onError={onError} />;
    return null;
  })}</div>;
}
