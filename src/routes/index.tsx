import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowDownToLine, ArrowRight, Check, CheckCheck, ChevronRight, CircleHelp, Code2, FileImage, Fingerprint, ImagePlus, Info, Layers, LoaderCircle, LockKeyhole, MapPin, ScanLine, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';
import JSZip from 'jszip';
import { type StripResult, type RemovedSegment } from 'metadata-remover';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cleanFilename, deliverFile, formatSize, inspectImage, MAX_BATCH_FILES, MAX_FILE_SIZE, resultBlob } from '@/lib/metadata';

type UpscalerRuntime = {
  upscale: (input: string, options?: { patchSize?: number; padding?: number }) => Promise<string>;
};
declare global {
  interface Window {
    tf?: { ready: () => Promise<void> };
    Upscaler?: new (options?: { model?: unknown }) => UpscalerRuntime;
    DefaultUpscalerJSModel?: unknown;
  }
}
const UPSCALER_SCRIPTS = [
  'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js',
  'https://cdn.jsdelivr.net/npm/@upscalerjs/default-model@latest/dist/umd/index.min.js',
  'https://cdn.jsdelivr.net/npm/upscaler@latest/dist/browser/umd/upscaler.min.js',
];
function loadExternalScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-upscaler-src="${src}"]`);
    if (existing?.dataset.loaded === 'true') { resolve(); return; }
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Não foi possível carregar o mecanismo de melhoria.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.upscalerSrc = src;
    script.onload = () => { script.dataset.loaded = 'true'; resolve(); };
    script.onerror = () => { script.remove(); reject(new Error('Falha ao carregar o mecanismo de melhoria. Verifique sua conexão e tente novamente.')); };
    document.head.appendChild(script);
  });
}
async function getImageUpscaler() {
  for (const src of UPSCALER_SCRIPTS) await loadExternalScript(src);
  const tf = window.tf;
  const UpscalerConstructor = window.Upscaler;
  const model = window.DefaultUpscalerJSModel;
  if (!tf || !UpscalerConstructor || !model) {
    throw new Error('O mecanismo de IA não ficou disponível neste navegador.');
  }
  await tf.ready();
  return new UpscalerConstructor({ model });
}


export const Route = createFileRoute('/')({
  head: () => ({ meta: [
    { title: 'Pixel Foundry — Privacidade de imagem, feita com precisão.' },
    { name: 'description', content: 'Remova EXIF, GPS, XMP e outros metadados de imagens JPG, PNG e WebP diretamente no navegador, sem perda de qualidade.' },
    { property: 'og:title', content: 'Pixel Foundry by Source Foundry' },
    { property: 'og:description', content: 'Limpe os metadados das suas fotos com processamento local e sem recompactação.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: Index,
});

type ImageEntry = { id: string; file: File; preview: string; metadata: RemovedSegment[]; result: StripResult | null; dimensions: string; error: string; cleaned: boolean; provenance: boolean };

type ExportFormat = 'image/png' | 'image/jpeg' | 'image/webp';

function ImageEditor() {
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState('');
  const [width, setWidth] = useState(1200);
  const [height, setHeight] = useState(1200);
  const [rotation, setRotation] = useState(0);
  const [flip, setFlip] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [blur, setBlur] = useState(0);
  const [watermark, setWatermark] = useState('');
  const [format, setFormat] = useState<ExportFormat>('image/png');
  const [quality, setQuality] = useState(88);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!source || !canvasRef.current) return;
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled || !canvasRef.current) return;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const targetWidth = Math.max(1, Math.min(6000, Math.round(width || image.naturalWidth)));
      const targetHeight = Math.max(1, Math.min(6000, Math.round(height || image.naturalHeight)));
      const quarterTurn = Math.abs(rotation % 180) === 90;
      canvas.width = quarterTurn ? targetHeight : targetWidth;
      canvas.height = quarterTurn ? targetWidth : targetHeight;
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(rotation * Math.PI / 180);
      ctx.scale(flip ? -1 : 1, 1);
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) blur(${blur}px)`;
      ctx.drawImage(image, -targetWidth / 2, -targetHeight / 2, targetWidth, targetHeight);
      ctx.filter = 'none';
      if (watermark.trim()) {
        const size = Math.max(16, Math.round(Math.min(targetWidth, targetHeight) * .035));
        ctx.font = `600 ${size}px sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = 'rgba(255,255,255,.82)';
        ctx.shadowColor = 'rgba(0,0,0,.65)';
        ctx.shadowBlur = 4;
        ctx.fillText(watermark.trim().slice(0, 80), targetWidth / 2 - size, targetHeight / 2 - size);
      }
      ctx.restore();
    };
    image.onerror = () => setMessage('Não foi possível abrir esta imagem.');
    image.src = source;
    return () => { cancelled = true; image.onload = null; image.onerror = null; };
  }, [source, width, height, rotation, flip, brightness, contrast, saturation, blur, watermark]);

  function choose(file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setMessage('Escolha uma imagem JPG, PNG ou WebP.');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setMessage('O editor aceita imagens de até 25 MB.');
      return;
    }
    const url = URL.createObjectURL(file);
    setSource(previous => { if (previous) URL.revokeObjectURL(previous); return url; });
    setFile(file);
    setMessage('');
    const image = new Image();
    image.onload = () => { setWidth(image.naturalWidth); setHeight(image.naturalHeight); URL.revokeObjectURL(image.src); };
    image.src = url;
    setRotation(0); setFlip(false); setBrightness(100); setContrast(100); setSaturation(100); setBlur(0); setWatermark('');
  }

  async function exportImage() {
    const canvas = canvasRef.current;
    if (!canvas || !file || busy) return;
    setBusy(true); setMessage('');
    try {
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('Falha ao exportar a imagem.')), format, format === 'image/png' ? undefined : quality / 100));
      const extension = format === 'image/jpeg' ? 'jpg' : format === 'image/webp' ? 'webp' : 'png';
      const base = file.name.replace(/\.[^.]+$/, '') || 'imagem';
      await deliverFile(blob, `${base}-editada.${extension}`);
      setMessage('Exportação preparada. O original continua intacto.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível exportar.');
    } finally { setBusy(false); }
  }

  function reset() {
    setRotation(0); setFlip(false); setBrightness(100); setContrast(100); setSaturation(100); setBlur(0); setWatermark('');
    if (file) { const image = new Image(); image.onload = () => { setWidth(image.naturalWidth); setHeight(image.naturalHeight); }; image.src = source; }
  }

  return <div className="editor-card">
    <input ref={inputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => { choose(event.target.files?.[0]); event.target.value = ''; }}/>
    {!file ? <button className="editor-empty" onClick={() => inputRef.current?.click()}><ImagePlus size={25}/><strong>Escolher imagem para editar</strong><span>JPG, PNG ou WebP · até 25 MB</span></button> : <div className="editor-layout">
      <div className="editor-preview"><canvas ref={canvasRef} aria-label="Prévia da imagem editada"/><span>PRÉVIA LOCAL</span></div>
      <div className="editor-controls">
        <div className="editor-control-head"><strong>{file.name}</strong><button className="enhance-secondary" onClick={() => inputRef.current?.click()}>Trocar imagem</button></div>
        <div className="editor-dimensions"><label>Largura (px)<input type="number" min="1" max="6000" value={width} onChange={event => setWidth(Number(event.target.value))}/></label><label>Altura (px)<input type="number" min="1" max="6000" value={height} onChange={event => setHeight(Number(event.target.value))}/></label></div>
        <div className="editor-buttons"><button className="enhance-secondary" onClick={() => setRotation(value => (value + 270) % 360)}>Girar à esquerda</button><button className="enhance-secondary" onClick={() => setRotation(value => (value + 90) % 360)}>Girar à direita</button><button className="enhance-secondary" onClick={() => setFlip(value => !value)}>Espelhar</button></div>
        <label className="editor-slider">Brilho <span>{brightness}%</span><input type="range" min="40" max="180" value={brightness} onChange={event => setBrightness(Number(event.target.value))}/></label>
        <label className="editor-slider">Contraste <span>{contrast}%</span><input type="range" min="40" max="180" value={contrast} onChange={event => setContrast(Number(event.target.value))}/></label>
        <label className="editor-slider">Saturação <span>{saturation}%</span><input type="range" min="0" max="200" value={saturation} onChange={event => setSaturation(Number(event.target.value))}/></label>
        <label className="editor-slider">Desfoque <span>{blur}px</span><input type="range" min="0" max="12" value={blur} onChange={event => setBlur(Number(event.target.value))}/></label>
        <label className="editor-watermark">Marca d'água em texto<input value={watermark} maxLength={80} placeholder="Ex.: @sua marca" onChange={event => setWatermark(event.target.value)}/></label>
        <div className="editor-export"><label>Formato<select value={format} onChange={event => setFormat(event.target.value as ExportFormat)}><option value="image/png">PNG</option><option value="image/jpeg">JPG</option><option value="image/webp">WebP</option></select></label><label>Qualidade <span>{quality}%</span><input type="range" min="40" max="100" value={quality} onChange={event => setQuality(Number(event.target.value))}/></label></div>
        <div className="editor-buttons"><button className="enhance-secondary" onClick={reset}>Redefinir ajustes</button><button className="button-primary" disabled={busy} onClick={() => void exportImage()}>{busy ? 'Exportando...' : 'Exportar imagem' } <ArrowDownToLine size={15}/></button></div>
      </div>
    </div>}
    {message && <p className="editor-message" role="status">{message}</p>}
    <p className="editor-footnote"><LockKeyhole size={14}/> O editor usa Canvas API do navegador. A exportação gera um novo arquivo e não modifica o original.</p>
  </div>;
}

function Index() {
  const [entries, setEntries] = useState<ImageEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState('');
  const [privacy, setPrivacy] = useState(false);
  const [details, setDetails] = useState<ImageEntry | null>(null);
  const [archive, setArchive] = useState<Blob | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [enhanceFile, setEnhanceFile] = useState<File | null>(null);
  const [enhancePreview, setEnhancePreview] = useState('');
  const [enhancedPreview, setEnhancedPreview] = useState('');
  const [enhancedBlob, setEnhancedBlob] = useState<Blob | null>(null);
  const [enhanceBusy, setEnhanceBusy] = useState(false);
  const [enhanceOpen, setEnhanceOpen] = useState(false);
  const [enhanceNotice, setEnhanceNotice] = useState('');
  const enhanceInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const previews = useRef(new Set<string>());
  useEffect(() => { setHydrated(true); return () => { for (const url of previews.current) URL.revokeObjectURL(url); }; }, []);
  useEffect(() => () => {
    if (enhancePreview) URL.revokeObjectURL(enhancePreview);
    if (enhancedPreview) URL.revokeObjectURL(enhancedPreview);
  }, [enhancePreview, enhancedPreview]);
  const successful = entries.filter(entry => entry.cleaned && entry.result);
  const pending = entries.filter(entry => !entry.cleaned && entry.result);
  const removedCount = successful.reduce((total, entry) => total + (entry.result?.removed.length ?? 0), 0);

  async function addFiles(files: File[]) {
    if (busy || !files.length) return;
    setNotice('');
    const room = MAX_BATCH_FILES - entries.length;
    if (files.length > room) setNotice(`Você pode adicionar até ${MAX_BATCH_FILES} imagens por vez. ${Math.max(0, room)} arquivo(s) desta seleção serão analisados.`);
    const selection = files.slice(0, Math.max(0, room));
    if (!selection.length) return;
    setBusy(true); setArchive(null);
    const added: ImageEntry[] = [];
    for (const file of selection) {
      const entry: ImageEntry = { id: crypto.randomUUID(), file, preview: '', metadata: [], result: null, dimensions: '', error: '', cleaned: false, provenance: false };
      try {
        if (file.size > MAX_FILE_SIZE) throw new Error('Esta imagem ultrapassa o limite de 50 MB.');
        const inspected = inspectImage(new Uint8Array(await file.arrayBuffer()));
        entry.metadata = inspected.metadata; entry.result = inspected.result; entry.provenance = inspected.provenance;
        entry.dimensions = inspected.dimensions ? `${inspected.dimensions.width} × ${inspected.dimensions.height}` : '';
        entry.preview = URL.createObjectURL(file); previews.current.add(entry.preview);
      } catch (error) { entry.error = error instanceof Error ? error.message : 'Não foi possível analisar este arquivo.'; }
      added.push(entry);
    }
    setEntries(previous => [...previous, ...added]); setBusy(false);
  }
  async function cleanAll() {
    setBusy(true); setNotice('');
    try {
      const updated = entries.map(entry => entry.result ? { ...entry, cleaned: true } : entry);
      const ready = updated.filter(entry => entry.cleaned && entry.result);
      if (ready.length > 1) {
        const zip = new JSZip();
        for (const [index, entry] of ready.entries()) if (entry.result) zip.file(`${String(index + 1).padStart(2, '0')}-${cleanFilename(entry.file.name)}`, entry.result.cleaned);
        setArchive(await zip.generateAsync({ type: 'blob', compression: 'STORE' }));
      }
      setEntries(updated);
    } catch { setNotice('Não foi possível preparar o ZIP. Tente novamente ou baixe as imagens individualmente.'); setEntries(previous => previous.map(entry => entry.result ? { ...entry, cleaned: true } : entry)); }
    finally { setBusy(false); }
  }
  function remove(id: string) {
    const entry = entries.find(item => item.id === id);
    if (entry?.preview) { URL.revokeObjectURL(entry.preview); previews.current.delete(entry.preview); }
    setEntries(previous => previous.filter(item => item.id !== id)); setArchive(null);
  }
  function reset() { for (const url of previews.current) URL.revokeObjectURL(url); previews.current.clear(); setEntries([]); setArchive(null); setNotice(''); }
  function save(blob: Blob, filename: string) { void deliverFile(blob, filename).catch(() => setNotice('Não foi possível iniciar o download. Tente novamente.')); }
  function chooseEnhanceFile(file: File | undefined) {
    if (!file) return;
    setEnhanceNotice('');
    setEnhancedBlob(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setEnhanceNotice('Use uma imagem JPG, PNG ou WebP.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setEnhanceNotice('Para manter o processamento estável no navegador, escolha uma imagem de até 12 MB.');
      return;
    }
    const nextPreview = URL.createObjectURL(file);
    setEnhancePreview(previous => {
      if (previous) URL.revokeObjectURL(previous);
      return nextPreview;
    });
    setEnhancedPreview(previous => {
      if (previous) URL.revokeObjectURL(previous);
      return '';
    });
    setEnhanceFile(file);
  }
  async function improveImage() {
    if (!enhanceFile || enhanceBusy) return;
    setEnhanceBusy(true);
    setEnhanceNotice('Carregando o modelo de IA. Na primeira utilização, o download pode demorar.');
    try {
      const image = new Image();
      image.src = enhancePreview;
      await image.decode();
      if (Math.max(image.naturalWidth, image.naturalHeight) > 1600) {
        throw new Error('Esta versão inicial aceita imagens com até 1600 px no lado maior para evitar falta de memória em celulares.');
      }
      const upscaler = await getImageUpscaler();
      setEnhanceNotice('Melhorando a imagem em 2x. Mantenha esta página aberta.');
      const output = await upscaler.upscale(enhancePreview, { patchSize: 64, padding: 5 });
      const response = await fetch(output);
      if (!response.ok) throw new Error('Não foi possível gerar a imagem melhorada.');
      const blob = await response.blob();
      if (!blob.type.startsWith('image/')) throw new Error('O modelo retornou um formato de imagem inválido.');
      const nextPreview = URL.createObjectURL(blob);
      setEnhancedPreview(previous => {
        if (previous) URL.revokeObjectURL(previous);
        return nextPreview;
      });
      setEnhancedBlob(blob);
      setEnhanceNotice('Imagem melhorada em 2x. Compare o resultado antes de baixar.');
    } catch (error) {
      setEnhanceNotice(error instanceof Error ? error.message : 'Não foi possível melhorar esta imagem neste dispositivo.');
    } finally {
      setEnhanceBusy(false);
    }
  }

  return <div className="app-shell">
    <header className="site-header">
      <a href="#" className="brand" aria-label="Pixel Foundry, by Source Foundry"><span className="brand-symbol"><ScanLine size={24} strokeWidth={2.2} /></span><span>pixel<span className="brand-light">foundry</span><span className="brand-dot">.</span></span></a>
      <nav aria-label="Navegação principal"><a className="nav-active" href="#ferramenta">Ferramenta</a><a href="#editor">Estúdio</a><a href="#seguranca">Segurança</a><a href="#como-funciona">Como funciona</a><button onClick={() => setPrivacy(true)}>Privacidade <ArrowRight size={14}/></button></nav>
      <span className="header-status"><span className="status-dot"/> 100% no seu navegador</span>
    </header>
    <main>
      <section className="intro">
        <div className="eyebrow"><span/> MENOS DADOS. MAIS PRIVACIDADE.</div>
        <h1>Sua imagem.<br/>Só <span className="highlight">a imagem.</span></h1>
        <p>Suas fotos contam mais do que você imagina.<br className="desktop-break"/> Remova os dados ocultos, não a qualidade.</p>
        <div className="intro-benefits"><span><Check size={15}/> Sem perda de qualidade</span><span><Check size={15}/> Sem enviar arquivos</span><span><Check size={15}/> Sem cadastro</span></div>
        <div className="intro-decoration" aria-hidden="true"><Fingerprint/></div>
      </section>

      <section className="workspace" id="ferramenta" aria-label="Remover metadados">
        <div className="tool-card">
          <div className="card-heading"><div><span className="step-label">01 / SUA IMAGEM</span><h2>Vamos deixar só o essencial.</h2></div><span className="local-tag"><LockKeyhole size={12}/> Processamento local</span></div>
          <input ref={input} type="file" className="sr-only" multiple accept="image/jpeg,image/png,image/webp" aria-label="Selecionar imagens" disabled={busy} onChange={event => { void addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }}/>
          <input ref={enhanceInput} type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={event => { chooseEnhanceFile(event.target.files?.[0]); event.target.value = ''; }}/>
          <div className={`dropzone ${dragging ? 'is-dragging' : ''} ${entries.length ? 'compact' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }} onDrop={event => { event.preventDefault(); setDragging(false); if (!busy) void addFiles(Array.from(event.dataTransfer.files)); }}>
            {!entries.length && <><div className="upload-art" aria-hidden="true"><div className="back-image"><FileImage/></div><div className="front-image"><ImagePlus size={32}/><span className="mini-plus">+</span></div><span className="art-spark"><Sparkles size={18}/></span></div><h3>{dragging ? 'Pode soltar. A gente cuida do resto.' : 'Arraste suas imagens para cá'}</h3><p>ou escolha os arquivos no seu dispositivo</p></>}
            <button className="button-primary" disabled={busy || !hydrated || entries.length >= MAX_BATCH_FILES} onClick={() => input.current?.click()}>{busy ? <LoaderCircle className="spin" size={17}/> : <Upload size={17}/>} {entries.length ? 'Adicionar imagens' : 'Selecionar imagens'} {!entries.length && <ArrowRight size={16}/>}</button>
            {!entries.length && <div className="file-types"><span>JPG</span><span>PNG</span><span>WEBP</span><i/> Até 50 MB por imagem</div>}
          </div>
          {entries.length > 0 && <div className="file-list"><div className="list-heading"><span>{entries.length} {entries.length === 1 ? 'imagem selecionada' : 'imagens selecionadas'}</span><button disabled={busy} onClick={reset}><Trash2 size={13}/> Limpar lista</button></div>{entries.map(entry => <div className={`file-row ${entry.error ? 'has-error' : ''}`} key={entry.id}>
            {entry.preview ? <img className="file-preview" src={entry.preview} alt=""/> : <div className="file-preview error-preview"><FileImage size={22}/></div>}
            <div className="file-info"><strong title={entry.file.name}>{entry.file.name}</strong><span>{formatSize(entry.file.size)} {entry.dimensions && `· ${entry.dimensions}`} {entry.result && `· ${entry.result.format.toUpperCase()}`}</span>{entry.error ? <p role="alert">{entry.error}</p> : <button className={`metadata-status ${entry.cleaned ? 'clean-status' : ''}`} onClick={() => setDetails(entry)}>{entry.cleaned ? <CheckCheck size={13}/> : <Info size={13}/>} {entry.cleaned ? (entry.provenance ? 'Credenciais C2PA removidas' : entry.result?.removed.length ? 'Imagem limpa' : 'Sem metadados removíveis') : entry.provenance ? 'Credenciais C2PA detectadas · prontas para remover' : entry.result?.removed.length ? `${entry.result.removed.length} bloco(s) pronto(s) para remover` : 'Nenhum metadado removível'} <ChevronRight size={12}/></button>}</div>
            {entry.cleaned && entry.result ? <button className="icon-button download-one" aria-label={`Baixar ${entry.file.name}`} onClick={() => save(resultBlob(entry.result!), cleanFilename(entry.file.name))}><ArrowDownToLine size={18}/></button> : null}
            <button disabled={busy} className="icon-button" aria-label={`Remover ${entry.file.name}`} onClick={() => remove(entry.id)}><X size={16}/></button>
          </div>)}</div>}
          {notice && <p className="notice" role="alert">{notice}</p>}
          {entries.length > 0 && <div className="action-bar"><div aria-live="polite">{successful.length ? <><ShieldCheck size={17}/><span>{successful.length} imagem(ns) processada(s) · {removedCount} bloco(s) removido(s)</span></> : <><LockKeyhole size={16}/><span>Seus arquivos continuam no seu dispositivo.</span></>}</div><div className="action-buttons"><button className="enhance-action" disabled={enhanceBusy} onClick={() => { setEnhanceOpen(true); const selected = entries.find(entry => !entry.error); if (selected) chooseEnhanceFile(selected.file); else setEnhanceNotice("Selecione uma imagem válida primeiro."); }}><Sparkles size={16}/> Melhorar qualidade</button>{pending.length > 0 ? <button className="button-primary" disabled={busy} onClick={() => void cleanAll()}>{busy ? <LoaderCircle className="spin" size={16}/> : <Sparkles size={16}/>} Remover metadados</button> : archive ? <button className="button-primary" onClick={() => save(archive, 'imagens-limpas.zip')}><ArrowDownToLine size={16}/> Baixar todas (ZIP)</button> : successful.length === 1 ? <button className="button-primary" onClick={() => { const entry = successful[0]; if (entry?.result) save(resultBlob(entry.result), cleanFilename(entry.file.name)); }}><ArrowDownToLine size={16}/> Baixar imagem limpa</button> : successful.length > 1 ? <button className="button-primary" disabled={busy} onClick={() => void cleanAll()}>Preparar ZIP</button> : null}</div></div>}
          {enhanceOpen && <div className="enhance-inline">
            <div className="enhance-inline-heading"><div><span className="step-label">MELHORIA COM INTELIGÊNCIA ARTIFICIAL</span><h3>Melhorar qualidade da imagem</h3></div><button className="icon-button" aria-label="Fechar melhoria de imagem" onClick={() => { setEnhanceOpen(false); setEnhanceNotice(''); }}><X size={16}/></button></div>
            {!enhanceFile ? <button className="enhance-picker" onClick={() => enhanceInput.current?.click()}><ImagePlus size={22}/><strong>Escolher imagem para melhorar</strong><span>JPG, PNG ou WebP · até 12 MB · lado maior até 1600 px</span></button> : <>
              <div className="enhance-comparison">
                <div><span>ORIGINAL</span><img src={enhancePreview} alt="Imagem original"/></div>
                {enhancedPreview && <div><span>RESULTADO · 2X</span><img src={enhancedPreview} alt="Imagem melhorada em duas vezes"/></div>}
              </div>
              <div className="enhance-controls">
                <button className="enhance-secondary" disabled={enhanceBusy} onClick={() => { setEnhanceFile(null); setEnhancedBlob(null); setEnhanceNotice(''); setEnhancePreview(previous => { if (previous) URL.revokeObjectURL(previous); return ''; }); setEnhancedPreview(previous => { if (previous) URL.revokeObjectURL(previous); return ''; }); enhanceInput.current?.click(); }}>Trocar imagem</button>
                <button className="button-primary" disabled={enhanceBusy} onClick={() => void improveImage()}>{enhanceBusy ? <LoaderCircle className="spin" size={16}/> : <Sparkles size={16}/>} {enhanceBusy ? 'Processando...' : enhancedBlob ? 'Melhorar novamente' : 'Melhorar em 2x'}</button>
                {enhancedBlob && <button className="enhance-secondary" onClick={() => void deliverFile(enhancedBlob, `${enhanceFile.name.replace(/\\.[^.]+$/, '')}-melhorada-2x.${enhancedBlob.type === 'image/jpeg' ? 'jpg' : enhancedBlob.type === 'image/webp' ? 'webp' : 'png'}`)}><ArrowDownToLine size={16}/> Baixar resultado</button>}
              </div>
            </>}
            {enhanceNotice && <p className="enhance-notice" role="status" aria-live="polite">{enhanceNotice}</p>}
            <p className="enhance-footnote"><LockKeyhole size={14}/> A imagem é processada no seu dispositivo. O modelo de IA é baixado de uma CDN na primeira utilização; suas fotos não são enviadas.</p>
          </div>}
          <div className="tool-footnote"><ShieldCheck size={15}/><span>Nenhuma imagem sai do seu dispositivo. Nem por um segundo.</span></div>
        </div>
        <aside className="privacy-card"><div className="privacy-top"><span className="privacy-icon"><ShieldCheck size={26}/></span><span className="tiny-label">PRIVACIDADE POR PADRÃO</span></div><h2>A foto é sua.<br/>Os dados também.</h2><p>Uma imagem pode revelar onde você esteve, quando foi tirada e até qual dispositivo usou.</p><div className="privacy-items"><div><MapPin size={18}/><span><strong>Localização GPS</strong><small>Coordenadas e lugares</small></span><span className="removed-mark">Removido <Check size={11}/></span></div><div><FileImage size={18}/><span><strong>Dados EXIF</strong><small>Câmera, data e dispositivo</small></span><span className="removed-mark">Removido <Check size={11}/></span></div><div><Layers size={18}/><span><strong>XMP e IPTC</strong><small>Autoria e informações incorporadas</small></span><span className="removed-mark">Quando compatíveis</span></div><div><ShieldCheck size={18}/><span><strong>Credenciais C2PA</strong><small>Registros de procedência incorporados</small></span><span className="removed-mark">Removíveis</span></div></div><div className="preserved"><CheckCheck size={18}/><span><strong>Qualidade original preservada</strong><small>Sem recompactar. Sem alterar os pixels.</small></span></div><button onClick={() => setPrivacy(true)} className="text-link">Entenda como protegemos seus arquivos <ArrowRight size={14}/></button></aside>
      </section>


      <section className="editor-section" id="editor" aria-labelledby="editor-title">
        <div className="editor-heading">
          <div><span className="step-label">02 / ESTÚDIO DE IMAGEM</span><h2 id="editor-title">Edite sem sair do navegador.</h2><p>Redimensione, ajuste, gire e exporte sua imagem. O arquivo original não é alterado.</p></div>
          <span className="local-tag"><LockKeyhole size={12}/> Processamento local</span>
        </div>
        <ImageEditor />
      </section>

      <div className="trust-strip"><span><LockKeyhole size={17}/> Seus arquivos não são armazenados</span><span><Code2 size={17}/> Tecnologia de código aberto</span><span><ShieldCheck size={17}/> Feito para sua privacidade</span></div>
      <section className="security-section" id="seguranca" aria-labelledby="security-title">
        <div className="security-heading"><span className="security-mark"><ShieldCheck size={25}/></span><div><span className="step-label">CAMADA DE PROTEÇÃO</span><h2 id="security-title">Segurança desde a primeira imagem.</h2><p>Controles aplicados para reduzir riscos durante o processamento.</p></div></div>
        <div className="security-grid">
          <article><LockKeyhole size={19}/><h3>Processamento local</h3><p>As imagens são analisadas no navegador, sem upload para a aplicação.</p><span className="security-state"><Check size={13}/> Ativo</span></article>
          <article><ShieldCheck size={19}/><h3>Validação do arquivo</h3><p>Assinatura real do formato verificada antes da análise; extensão não é suficiente.</p><span className="security-state"><Check size={13}/> Ativo</span></article>
          <article><Layers size={19}/><h3>Limites de processamento</h3><p>Até 50 MB por imagem e 20 arquivos por lote para conter consumo excessivo.</p><span className="security-state"><Check size={13}/> Ativo</span></article>
          <article><Fingerprint size={19}/><h3>Proteção da origem</h3><p>Credenciais C2PA compatíveis são identificadas e removidas da cópia limpa.</p><span className="security-state"><Check size={13}/> Ativo</span></article>
        </div>
        <p className="security-disclaimer">A ferramenta não é um antivírus e não garante que uma imagem seja segura para qualquer sistema. Não abra arquivos desconhecidos fora de ambientes confiáveis.</p>
      </section>
      <section className="how-section" id="como-funciona"><div className="section-heading"><div><span className="step-label">SIMPLES, DO INÍCIO AO FIM</span><h2>Três passos. Nenhum rastro extra.</h2></div><span className="section-note">Tudo acontece aqui mesmo. <ArrowDown size={15}/></span></div><div className="steps-grid"><div><span className="step-number">01</span><div><h3>Escolha suas imagens</h3><p>Arraste ou selecione uma ou várias fotos em JPG, PNG ou WebP.</p></div><Upload size={22}/></div><div><span className="step-number">02</span><div><h3>Remova os metadados</h3><p>Veja os dados encontrados e limpe os arquivos com um clique.</p></div><Sparkles size={22}/></div><div><span className="step-number">03</span><div><h3>Baixe e compartilhe</h3><p>Salve suas imagens limpas, com a mesma qualidade de antes.</p></div><ArrowDownToLine size={22}/></div></div></section>
      <section className="faq-section" id="duvidas"><div><span className="step-label">BOM SABER</span><h2>Privacidade sem<br/>ponto de interrogação.</h2><p><CircleHelp size={16}/> Respostas claras, como suas imagens.</p></div><Accordion type="single" collapsible className="faq-list"><AccordionItem value="metadata"><AccordionTrigger>O que são metadados de uma imagem?</AccordionTrigger><AccordionContent>São informações guardadas dentro do arquivo, como localização GPS, data, câmera, comentários e dados de autoria. A ferramenta identifica os blocos removíveis sem exibir ou enviar seus dados pessoais.</AccordionContent></AccordionItem><AccordionItem value="quality"><AccordionTrigger>A imagem perde qualidade?</AccordionTrigger><AccordionContent>Não. O processamento remove blocos de metadados sem recompactar a imagem. Os pixels e os perfis de cor são preservados. Fotos que dependem da orientação EXIF podem aparecer giradas após a remoção dessa informação.</AccordionContent></AccordionItem><AccordionItem value="files"><AccordionTrigger>Meus arquivos são enviados para algum servidor?</AccordionTrigger><AccordionContent>Não. A leitura, limpeza e preparação do download acontecem no seu navegador. As imagens ficam apenas na memória desta página; ao fechar ou atualizar, a lista é descartada.</AccordionContent></AccordionItem><AccordionItem value="formats"><AccordionTrigger>Quais formatos e metadados são suportados?</AccordionTrigger><AccordionContent>JPG/JPEG, PNG e WebP, até 50 MB por imagem e 20 arquivos por lote. A limpeza abrange metadados compatíveis de EXIF/GPS, XMP, IPTC e comentários. Credenciais C2PA incorporadas são removidas da cópia limpa. Marcas d’água invisíveis incorporadas aos pixels, como SynthID, não são metadados e não são removidas. GIF, HEIC, PDF, vídeo e áudio não são suportados.</AccordionContent></AccordionItem></Accordion></section>
    </main>
    <footer className="site-footer">
      <div className="footer-main">
        <div className="footer-about">
          <a href="#" className="brand footer-brand" aria-label="Pixel Foundry, by Source Foundry"><span className="brand-symbol"><ScanLine size={19}/></span><span>pixel<span className="brand-light">foundry</span><span className="brand-dot">.</span></span></a>
          <p>Privacidade de imagem, feita com precisão. Uma ferramenta da Source Foundry para remover metadados sem tirar a qualidade da sua foto.</p>
          <span className="footer-company">UM PRODUTO <strong>SOURCE FOUNDRY</strong></span>
        </div>
        <div className="footer-column">
          <span className="footer-heading">EXPLORE</span>
          <a href="#ferramenta">Ferramenta</a>
          <a href="#seguranca">Segurança</a>
          <a href="#como-funciona">Como funciona</a>
        </div>
        <div className="footer-column">
          <span className="footer-heading">COMPROMISSO</span>
          <span>Processamento no navegador</span>
          <span>Sem envio de imagens</span>
          <span>Sem cadastro</span>
        </div>
        <div className="footer-signoff">
          <span className="footer-heading">SOURCE FOUNDRY</span>
          <p>Tecnologia construída com intenção. Privacidade em primeiro lugar.</p>
          <a href="#ferramenta" className="footer-backtop">VOLTAR AO TOPO <ArrowRight size={13}/></a>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} Source Foundry. Todos os direitos reservados.</span>
        <span>Pixel Foundry <i/> Feito para proteger o que é seu.</span>
      </div>
    </footer>
    <Dialog open={privacy} onOpenChange={setPrivacy}><DialogContent><DialogHeader><DialogTitle>Sua privacidade vem primeiro.</DialogTitle><DialogDescription>Transparência sobre o que acontece com suas imagens.</DialogDescription></DialogHeader><div className="dialog-copy"><p><strong>Processamento local.</strong> As imagens são lidas e limpas no seu navegador. Não há envio de arquivos nem armazenamento de fotos em servidores.</p><p><strong>Sessão temporária.</strong> Ao remover uma imagem da lista, fechar ou atualizar a página, os arquivos deixam de estar disponíveis na ferramenta. Seus originais não são alterados.</p><p><strong>Sem recompactação.</strong> O processamento remove blocos de metadados sem recompactar a imagem, preservando os pixels e os perfis de cor.</p><p><strong>Limites importantes.</strong> A remoção de EXIF pode mudar a orientação exibida. Quando detectamos credenciais C2PA, mantemos o arquivo original sem alterações; não verificamos a validade das assinaturas. Informações visíveis na foto e o nome do arquivo não são ocultados.</p></div></DialogContent></Dialog>
    <Dialog open={details !== null} onOpenChange={open => { if (!open) setDetails(null); }}><DialogContent><DialogHeader><DialogTitle>Metadados da imagem</DialogTitle><DialogDescription className="break-all">{details?.file.name}</DialogDescription></DialogHeader><div className="dialog-copy"><p>{details?.cleaned ? 'Os blocos abaixo foram removidos da cópia limpa. O arquivo original permanece intacto.' : 'Estes blocos serão removidos da cópia limpa. O arquivo original permanece intacto.'}</p>{details?.result?.removed.length ? <div className="metadata-table">{details.result.removed.map((segment, index) => <div key={`${segment.kind}-${index}`}><span>{segment.kind}</span><span>{formatSize(segment.bytes)}</span></div>)}</div> : <p>Nenhum metadado removível encontrado. Isso não garante anonimato: o conteúdo visível e o nome da imagem continuam presentes.</p>}<p className="metadata-note"><ShieldCheck size={16}/> Os valores pessoais não são exibidos; apenas o tipo e tamanho dos blocos.</p>{details?.provenance && <p>Credenciais C2PA detectadas: o manifesto incorporado será removido da cópia limpa. Isso não remove marcas d’água invisíveis incorporadas aos pixels, como SynthID.</p>}</div></DialogContent></Dialog>
  </div>;
}
