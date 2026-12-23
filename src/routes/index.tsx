import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowDownToLine, ArrowRight, Check, CheckCheck, ChevronRight, CircleHelp, Code2, FileImage, Fingerprint, ImagePlus, Info, Layers, LoaderCircle, LockKeyhole, MapPin, ScanLine, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';
import JSZip from 'jszip';
import { type StripResult, type RemovedSegment } from 'metadata-remover';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cleanFilename, deliverFile, formatSize, inspectImage, MAX_BATCH_FILES, MAX_FILE_SIZE, resultBlob, cleanSelected, metadataGroup, METADATA_GROUPS, readPhotoFacts, type MetadataGroup, type PhotoFacts } from '@/lib/metadata';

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

type ImageEntry = { id: string; file: File; preview: string; metadata: RemovedSegment[]; result: StripResult | null; dimensions: string; error: string; cleaned: boolean; provenance: boolean; facts: PhotoFacts; factsFailed: boolean };

function Index() {
  const [entries, setEntries] = useState<ImageEntry[]>([]);
  const [groups, setGroups] = useState<MetadataGroup[]>(['exif', 'text', 'provenance']);
  const [loadingCount, setLoadingCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState('');
  const [privacy, setPrivacy] = useState(false);
  const [details, setDetails] = useState<ImageEntry | null>(null);
  const [archive, setArchive] = useState<Blob | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark' | 'auto'>('auto');
  const themeRef = useRef<'light' | 'dark' | 'auto'>('auto');
  const input = useRef<HTMLInputElement>(null);
  const previews = useRef(new Set<string>());
  useEffect(() => {
    setHydrated(true);
    const saved = window.localStorage.getItem('imagem-limpa-theme');
    const selected = saved === 'light' || saved === 'dark' || saved === 'auto' ? saved : 'auto';
    setTheme(selected);
    themeRef.current = selected;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', selected === 'dark' || (selected === 'auto' && media.matches));
    apply();
    const onChange = () => { if (themeRef.current === 'auto') document.documentElement.classList.toggle('dark', media.matches); };
    media.addEventListener('change', onChange);
    return () => { media.removeEventListener('change', onChange); for (const url of previews.current) URL.revokeObjectURL(url); };
  }, []);
  function changeTheme(next: 'light' | 'dark' | 'auto') {
    setTheme(next);
    themeRef.current = next;
    window.localStorage.setItem('imagem-limpa-theme', next);
    document.documentElement.classList.toggle('dark', next === 'dark' || (next === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches));
  }
  const successful = entries.filter(entry => entry.cleaned && entry.result);
  const pending = entries.filter(entry => !entry.cleaned && entry.result);
  const removedCount = successful.reduce((total, entry) => total + (entry.result?.removed.length ?? 0), 0);

  const focused = entries.find(entry => !entry.error);
  function toggleGroup(id: MetadataGroup) {
    setGroups(previous => previous.includes(id) ? previous.filter(group => group !== id) : [...previous, id]);
    setEntries(previous => previous.map(entry => ({ ...entry, cleaned: false })));
    setArchive(null);
  }
  function groupState(id: MetadataGroup) {
    if (!entries.some(entry => entry.result)) return 'Pronto para limpar';
    const found = entries.reduce((count, entry) => count + entry.metadata.filter(segment => metadataGroup(segment.kind) === id).length, 0);
    const removed = successful.reduce((count, entry) => count + (entry.result?.removed.filter(segment => metadataGroup(segment.kind) === id).length ?? 0), 0);
    if (removed) return `Removido (${removed} ${removed === 1 ? 'bloco' : 'blocos'})`;
    if (!found) return 'Não encontrado';
    return groups.includes(id) ? `${found} para remover` : `${found} mantido(s)`;
  }
  async function addFiles(files: File[]) {
    if (busy || !files.length) return;
    setNotice('');
    const room = MAX_BATCH_FILES - entries.length;
    if (files.length > room) setNotice(`Você pode adicionar até ${MAX_BATCH_FILES} imagens por vez. ${Math.max(0, room)} arquivo(s) desta seleção serão analisados.`);
    const selection = files.slice(0, Math.max(0, room));
    if (!selection.length) return;
    setBusy(true); setLoadingCount(selection.length); setArchive(null);
    const added: ImageEntry[] = [];
    for (const file of selection) {
      const entry: ImageEntry = { id: crypto.randomUUID(), file, preview: '', metadata: [], result: null, dimensions: '', error: '', cleaned: false, provenance: false, facts: [], factsFailed: false };
      try {
        if (file.size > MAX_FILE_SIZE) throw new Error('Esta imagem ultrapassa o limite de 50 MB.');
        const bytes = new Uint8Array(await file.arrayBuffer());
        const inspected = inspectImage(bytes);
        const reading = await readPhotoFacts(bytes);
        entry.facts = reading.facts; entry.factsFailed = reading.failed;
        entry.metadata = inspected.metadata; entry.result = inspected.result; entry.provenance = inspected.provenance;
        entry.dimensions = inspected.dimensions ? `${inspected.dimensions.width} × ${inspected.dimensions.height}` : '';
        entry.preview = URL.createObjectURL(file); previews.current.add(entry.preview);
      } catch (error) { entry.error = error instanceof Error ? error.message : 'Não foi possível analisar este arquivo.'; }
      added.push(entry);
    }
    setEntries(previous => [...previous, ...added]); setLoadingCount(0); setBusy(false);
  }
  async function cleanAll() {
    setBusy(true); setNotice('');
    try {
      const updated = await Promise.all(entries.map(async entry => entry.result ? { ...entry, result: cleanSelected(new Uint8Array(await entry.file.arrayBuffer()), groups), cleaned: true } : entry));
      setEntries(updated);
      const ready = updated.filter(entry => entry.cleaned && entry.result);
      if (ready.length > 1) {
        const zip = new JSZip();
        for (const [index, entry] of ready.entries()) if (entry.result) zip.file(`${String(index + 1).padStart(2, '0')}-${cleanFilename(entry.file.name)}`, entry.result.cleaned);
        setArchive(await zip.generateAsync({ type: 'blob', compression: 'STORE' }));
      }
      setEntries(updated);
    } catch { setNotice('Não foi possível preparar os arquivos. Tente novamente; as cópias já preparadas podem ser baixadas individualmente.'); }
    finally { setBusy(false); }
  }
  function remove(id: string) {
    const entry = entries.find(item => item.id === id);
    if (entry?.preview) { URL.revokeObjectURL(entry.preview); previews.current.delete(entry.preview); }
    setEntries(previous => previous.filter(item => item.id !== id)); setArchive(null);
  }
  function reset() { for (const url of previews.current) URL.revokeObjectURL(url); previews.current.clear(); setEntries([]); setArchive(null); setNotice(''); }
  function save(blob: Blob, filename: string) { void deliverFile(blob, filename).catch(() => setNotice('Não foi possível iniciar o download. Tente novamente.')); }
  return <div className="app-shell">
    <header className="site-header">
      <a href="#" className="brand" aria-label="Pixel Foundry, by Source Foundry"><span className="brand-symbol"><ScanLine size={24} strokeWidth={2.2} /></span><span>pixel<span className="brand-light">foundry</span><span className="brand-dot">.</span></span></a>
      <nav aria-label="Navegação principal"><a className="nav-active" href="#ferramenta">Ferramenta</a><a href="#seguranca">Segurança</a><a href="#como-funciona">Como funciona</a><button onClick={() => setPrivacy(true)}>Privacidade <ArrowRight size={14}/></button></nav>
      <div className="header-tools"><label className="theme-control"><span>Tema</span><select aria-label="Tema de cores" value={theme} onChange={event => changeTheme(event.target.value as 'light' | 'dark' | 'auto')}><option value="light">Claro</option><option value="dark">Escuro</option><option value="auto">Automático</option></select></label><span className="header-status"><span className="status-dot"/> 100% no seu navegador</span></div>
    </header>
    <main>
      <section className="intro">
        <div className="eyebrow">PRIVACIDADE DE IMAGEM</div>
        <h1>Sua imagem.<br/>Só <span className="highlight">a imagem.</span></h1>
        <p>Suas fotos contam mais do que você imagina.<br className="desktop-break"/> Remova os dados ocultos, não a qualidade.</p>
        <div className="intro-benefits"><span><Check size={15}/> Sem perda de qualidade</span><span><Check size={15}/> Sem enviar arquivos</span><span><Check size={15}/> Sem cadastro</span></div>
        <div className="intro-actions"><a href="#como-funciona" className="button-secondary">Como funciona <ArrowDown size={15}/></a></div>
      </section>

      <section className="workspace" id="ferramenta" aria-label="Remover metadados">
        <div className="tool-card">
          <div className="card-heading"><div><h2>Escolha o que sua foto compartilha.</h2></div><span className="local-tag"><LockKeyhole size={12}/> Processamento local</span></div>
          <input ref={input} type="file" className="sr-only" multiple accept="image/jpeg,image/png,image/webp" aria-label="Selecionar imagens" disabled={busy} onChange={event => { void addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }}/>
          <div className={`dropzone ${dragging ? 'is-dragging' : ''} ${entries.length ? 'compact' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }} onDrop={event => { event.preventDefault(); setDragging(false); if (!busy) void addFiles(Array.from(event.dataTransfer.files)); }}>
            {!entries.length && <><Upload className="upload-symbol" size={30} aria-hidden="true"/><h3>{dragging ? 'Solte as imagens aqui' : 'Arraste suas imagens para cá'}</h3><p>ou escolha os arquivos no seu dispositivo</p></>}
            <button className="button-primary" disabled={busy || !hydrated || entries.length >= MAX_BATCH_FILES} onClick={() => input.current?.click()}>{busy ? <LoaderCircle className="spin" size={17}/> : <Upload size={17}/>} {entries.length ? 'Adicionar imagens' : 'Selecionar imagens'} {!entries.length && <ArrowRight size={16}/>}</button>
            {!entries.length && <div className="file-types"><span>JPG</span><span>PNG</span><span>WEBP</span><i/> Até 50 MB por imagem</div>}
          </div>
          {loadingCount > 0 && <div className="loading-list" role="status"><div className="loading-label"><LoaderCircle size={15} className="spin"/> Analisando {loadingCount} imagem(ns)…</div>{Array.from({ length: Math.min(loadingCount, 3) }, (_, index) => <div className="skeleton-row" key={index}><span/><div><i/><i/></div></div>)}</div>}
          {entries.length > 0 && <fieldset className="clean-options" disabled={busy}><legend>O que remover das cópias?</legend>{METADATA_GROUPS.map(group => <label key={group.id}><input type="checkbox" checked={groups.includes(group.id)} onChange={() => toggleGroup(group.id)}/><span><strong>{group.label}</strong><small>{group.description}</small></span></label>)}<p>Escolha aplicada a todas as imagens. Dados não selecionados permanecem na cópia.</p></fieldset>}
          {entries.length > 0 && <div className="file-list"><div className="list-heading"><span>{entries.length} {entries.length === 1 ? 'imagem selecionada' : 'imagens selecionadas'}</span><button disabled={busy} onClick={reset}><Trash2 size={13}/> Limpar lista</button></div>{entries.map(entry => <div className={`file-row ${entry.error ? 'has-error' : ''}`} key={entry.id}>
            {entry.preview ? <img className="file-preview" src={entry.preview} alt=""/> : <div className="file-preview error-preview"><FileImage size={22}/></div>}
            <div className="file-info"><strong title={entry.file.name}>{entry.file.name}</strong><span>{formatSize(entry.file.size)} {entry.dimensions && `· ${entry.dimensions}`} {entry.result && `· ${entry.result.format.toUpperCase()}`}</span>{entry.error ? <p role="alert">{entry.error}</p> : <button className={`metadata-status ${entry.cleaned ? 'clean-status' : ''}`} onClick={() => setDetails(entry)}>{entry.cleaned ? <CheckCheck size={13}/> : <Info size={13}/>} {entry.cleaned ? (entry.result?.removed.length ? `${entry.result.removed.length} bloco(s) removido(s) · ver resumo` : 'Nenhum bloco removido') : entry.provenance ? 'Credenciais C2PA detectadas · ver dados' : entry.metadata.length ? `${entry.metadata.length} bloco(s) encontrado(s) · ver dados` : 'Nenhum metadado removível'} <ChevronRight size={12}/></button>}</div>
            {entry.cleaned && entry.result ? <button className="icon-button download-one" aria-label={`Baixar ${entry.file.name}`} onClick={() => save(resultBlob(entry.result!), cleanFilename(entry.file.name))}><ArrowDownToLine size={18}/></button> : null}
            <button disabled={busy} className="icon-button" aria-label={`Remover ${entry.file.name}`} onClick={() => remove(entry.id)}><X size={16}/></button>
          </div>)}</div>}
          {successful.length > 0 && <div className="batch-summary" aria-label="Resumo da limpeza"><div><span>Imagens preparadas</span><strong>{successful.length}</strong></div><div><span>Antes</span><strong>{formatSize(successful.reduce((n, entry) => n + entry.file.size, 0))}</strong></div><div><span>Depois</span><strong>{formatSize(successful.reduce((n, entry) => n + (entry.result?.cleaned.length ?? 0), 0))}</strong></div><div><span>Blocos removidos</span><strong>{removedCount}</strong></div><div><span>Qualidade</span><strong>Original</strong></div></div>}
          {notice && <p className="notice" role="alert">{notice}</p>}
          {entries.length > 0 && <div className="action-bar"><div aria-live="polite">{successful.length ? <><ShieldCheck size={17}/><span>{successful.length} imagem(ns) processada(s) · {removedCount} bloco(s) removido(s)</span></> : <><LockKeyhole size={16}/><span>Seus arquivos continuam no seu dispositivo.</span></>}</div><div className="action-buttons">{pending.length > 0 ? <button className="button-primary" disabled={busy || !groups.length} onClick={() => void cleanAll()}>{busy ? <LoaderCircle className="spin" size={16}/> : <Sparkles size={16}/>} Remover metadados</button> : archive ? <button className="button-primary" onClick={() => save(archive, 'imagens-limpas.zip')}><ArrowDownToLine size={16}/> Baixar todas (ZIP)</button> : successful.length === 1 ? <button className="button-primary" onClick={() => { const entry = successful[0]; if (entry?.result) save(resultBlob(entry.result), cleanFilename(entry.file.name)); }}><ArrowDownToLine size={16}/> Baixar imagem limpa</button> : successful.length > 1 ? <button className="button-primary" disabled={busy || !groups.length} onClick={() => void cleanAll()}>Preparar ZIP</button> : null}</div></div>}
          <div className="tool-footnote"><ShieldCheck size={15}/><span>Nenhuma imagem sai do seu dispositivo. Nem por um segundo.</span></div>
        </div>
        <aside className="privacy-card" aria-label="Dados da foto"><h2>{focused ? 'O que sua foto revela.' : 'Além do que se vê.'}</h2><p>{focused ? 'Dados encontrados no arquivo original. Você decide o que fica na cópia.' : 'Localização, celular e data podem acompanhar uma foto sem aparecer nela. Veja o que está no arquivo antes de compartilhar.'}</p>
          {focused && <div className="photo-facts"><span className="facts-filename">{focused.file.name}</span>{focused.facts.length ? focused.facts.map(fact => <div key={fact.label}><span>{fact.label}</span><strong>{fact.value}</strong></div>) : <p>{focused.factsFailed ? 'Não foi possível ler os valores deste arquivo. Os blocos removíveis continuam disponíveis abaixo.' : 'Nenhum valor legível de câmera, data, autoria ou GPS encontrado. Ainda pode haver outros blocos de metadados.'}</p>}{entries.filter(entry => !entry.error).length > 1 && <small>Mostrando a primeira imagem. Abra “ver dados” na lista para consultar as outras.</small>}</div>}
          <div className="privacy-items">{METADATA_GROUPS.map(group => <div key={group.id}><span><strong>{group.label}</strong><small>{group.id === 'exif' ? 'EXIF e GPS, removidos juntos' : group.id === 'text' ? 'XMP, IPTC e comentários' : 'C2PA incorporado'}</small></span><span className="removed-mark">{groupState(group.id)}</span></div>)}</div><div className="preserved"><Check size={18}/><span><strong>Os pixels não mudam.</strong><small>O original permanece intacto.</small></span></div><button onClick={() => setPrivacy(true)} className="text-link">Limites e privacidade <ArrowRight size={14}/></button></aside>
      </section>


      <section className="security-section" id="seguranca" aria-labelledby="security-title"><div className="security-heading"><div><h2 id="security-title">Suas fotos ficam com você.</h2><p>Leitura, limpeza e download no navegador. Sem cadastro, sem envio de imagens.</p></div></div><p className="security-disclaimer">A limpeza remove apenas os grupos escolhidos. Não oculta pessoas, lugares visíveis, nomes de arquivo ou marcas d’água nos pixels. A remoção do EXIF pode mudar a orientação exibida. Até 20 imagens de 50 MB por lote.</p></section>
      <section className="how-section" id="como-funciona"><div className="section-heading"><div><h2>Como funciona</h2></div><span className="section-note">Tudo acontece aqui mesmo. <ArrowDown size={15}/></span></div><div className="steps-grid"><div><span className="step-number">01</span><div><h3>Escolha suas imagens</h3><p>Arraste ou selecione uma ou várias fotos em JPG, PNG ou WebP.</p></div><Upload size={22}/></div><div><span className="step-number">02</span><div><h3>Remova os metadados</h3><p>Veja os dados encontrados e escolha os grupos que quer remover.</p></div><Sparkles size={22}/></div><div><span className="step-number">03</span><div><h3>Baixe e compartilhe</h3><p>Salve suas imagens limpas, com a mesma qualidade de antes.</p></div><ArrowDownToLine size={22}/></div></div></section>
      <section className="faq-section" id="duvidas"><div><h2>Dúvidas frequentes</h2><p>O que muda — e o que continua igual.</p></div><Accordion type="single" collapsible className="faq-list"><AccordionItem value="metadata"><AccordionTrigger>O que são metadados de uma imagem?</AccordionTrigger><AccordionContent>São informações guardadas dentro do arquivo, como localização GPS, data, câmera, comentários e dados de autoria. A ferramenta identifica os blocos removíveis e mostra os valores que consegue ler, apenas no seu navegador.</AccordionContent></AccordionItem><AccordionItem value="quality"><AccordionTrigger>A imagem perde qualidade?</AccordionTrigger><AccordionContent>Não. O processamento remove blocos de metadados sem recompactar a imagem. Os pixels e os perfis de cor são preservados. Fotos que dependem da orientação EXIF podem aparecer giradas após a remoção dessa informação.</AccordionContent></AccordionItem><AccordionItem value="files"><AccordionTrigger>Meus arquivos são enviados para algum servidor?</AccordionTrigger><AccordionContent>Não. A leitura, limpeza e preparação do download acontecem no seu navegador. As imagens ficam apenas na memória desta página; ao fechar ou atualizar, a lista é descartada.</AccordionContent></AccordionItem><AccordionItem value="formats"><AccordionTrigger>Quais formatos e metadados são suportados?</AccordionTrigger><AccordionContent>JPG/JPEG, PNG e WebP, até 50 MB por imagem e 20 arquivos por lote. A limpeza abrange metadados compatíveis de EXIF/GPS, XMP, IPTC e comentários. Credenciais C2PA incorporadas são removidas quando o grupo de credenciais é selecionado. Marcas d’água invisíveis incorporadas aos pixels, como SynthID, não são metadados e não são removidas. GIF, HEIC, PDF, vídeo e áudio não são suportados.</AccordionContent></AccordionItem></Accordion></section>
    </main>
    <footer className="site-footer simple-footer"><a href="#" className="brand footer-brand">pixel<span className="brand-light">foundry</span><span className="brand-dot">.</span></a><span>Uma ferramenta da Source Foundry.</span><button className="text-link" onClick={() => setPrivacy(true)}>Privacidade <ArrowRight size={14}/></button></footer>
    <Dialog open={privacy} onOpenChange={setPrivacy}><DialogContent><DialogHeader><DialogTitle>Sua privacidade vem primeiro.</DialogTitle><DialogDescription>Transparência sobre o que acontece com suas imagens.</DialogDescription></DialogHeader><div className="dialog-copy"><p><strong>Processamento local.</strong> As imagens são lidas e limpas no seu navegador. Não há envio de arquivos nem armazenamento de fotos em servidores.</p><p><strong>Sessão temporária.</strong> Ao remover uma imagem da lista, fechar ou atualizar a página, os arquivos deixam de estar disponíveis na ferramenta. Seus originais não são alterados.</p><p><strong>Sem recompactação.</strong> O processamento remove blocos de metadados sem recompactar a imagem, preservando os pixels e os perfis de cor.</p><p><strong>Limites importantes.</strong> A remoção de EXIF pode mudar a orientação exibida. Quando detectamos credenciais C2PA, mantemos o arquivo original sem alterações; não verificamos a validade das assinaturas. Informações visíveis na foto e o nome do arquivo não são ocultados.</p></div></DialogContent></Dialog>
    <Dialog open={details !== null} onOpenChange={open => { if (!open) setDetails(null); }}><DialogContent><DialogHeader><DialogTitle>Metadados da imagem</DialogTitle><DialogDescription className="break-all">{details?.file.name}</DialogDescription></DialogHeader><div className="dialog-copy"><p>{details?.cleaned ? 'O resumo abaixo mostra o que foi removido da cópia e o que foi mantido. O arquivo original permanece intacto.' : 'Os valores abaixo pertencem ao original. A seleção de grupos define o que será removido. O arquivo original permanece intacto.'}</p>{details?.facts.length ? <div className="photo-facts dialog-facts">{details.facts.map(fact => <div key={fact.label}><span>{fact.label}</span><strong>{fact.value}</strong></div>)}</div> : <p>{details?.factsFailed ? 'Leitura de valores indisponível neste arquivo.' : 'Nenhum valor pessoal legível encontrado.'}</p>}{details?.metadata.length ? <div className="metadata-table">{details.metadata.map((segment, index) => <div key={`${segment.kind}-${index}`}><span>{segment.kind}<small>{details.cleaned ? (details.result?.removed.some(item => item.kind === segment.kind) ? "Removido" : "Mantido") : (groups.includes(metadataGroup(segment.kind)) ? "Selecionado para remover" : "Será mantido")}</small></span><span>{formatSize(segment.bytes)}</span></div>)}</div> : <p>Nenhum metadado removível encontrado. Isso não garante anonimato: o conteúdo visível e o nome da imagem continuam presentes.</p>}<p className="metadata-note"><ShieldCheck size={16}/> Valores lidos somente no seu navegador. A ausência de GPS não garante que a foto esconda o local.</p>{details?.provenance && <p>Credenciais C2PA detectadas: o manifesto incorporado só é removido se o grupo de credenciais estiver selecionado. Isso não remove marcas d’água invisíveis incorporadas aos pixels, como SynthID.</p>}</div></DialogContent></Dialog>
  </div>;
}
