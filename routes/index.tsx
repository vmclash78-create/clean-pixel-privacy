import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowDownToLine, ArrowRight, Check, CheckCheck, ChevronRight, CircleHelp, Code2, FileImage, Fingerprint, ImagePlus, Info, Layers, LoaderCircle, LockKeyhole, MapPin, ScanLine, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';
import JSZip from 'jszip';
import { type StripResult, type RemovedSegment } from 'metadata-remover';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cleanFilename, deliverFile, formatSize, inspectImage, MAX_BATCH_FILES, resultBlob } from '@/lib/metadata';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [
    { title: 'Imagem Limpa — Remova metadados. Preserve sua privacidade.' },
    { name: 'description', content: 'Remova EXIF, GPS, XMP e outros metadados de imagens JPG, PNG e WebP diretamente no navegador, sem perda de qualidade.' },
    { property: 'og:title', content: 'Imagem Limpa — Sua imagem, só a imagem.' },
    { property: 'og:description', content: 'Limpe os metadados das suas fotos com processamento local e sem recompactação.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: Index,
});

type ImageEntry = { id: string; file: File; preview: string; metadata: RemovedSegment[]; result: StripResult | null; dimensions: string; error: string; cleaned: boolean; provenance: boolean };
function Index() {
  const [entries, setEntries] = useState<ImageEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState('');
  const [privacy, setPrivacy] = useState(false);
  const [details, setDetails] = useState<ImageEntry | null>(null);
  const [archive, setArchive] = useState<Blob | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const previews = useRef(new Set<string>());
  useEffect(() => { setHydrated(true); return () => { for (const url of previews.current) URL.revokeObjectURL(url); }; }, []);
  const successful = entries.filter(entry => entry.cleaned && entry.result);
  const pending = entries.filter(entry => !entry.cleaned && entry.result);
  const removedCount = successful.reduce((total, entry) => total + (entry.result?.removed.length ?? 0), 0);\n  const removedIn = (pattern: RegExp) => successful.reduce((total, entry) => total + (entry.result?.removed.filter(segment => pattern.test(segment.kind)).length ?? 0), 0);\n  const categoryStatus = (count: number) => successful.length ? (count ? `Removido (${count} blocos)` : 'Nenhum encontrado') : 'Pronto para limpar';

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
        if (file.size > 50 * 1024 * 1024) throw new Error('Esta imagem ultrapassa o limite de 50 MB.');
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

  return <div className="app-shell">
    <header className="site-header">
      <a href="#" className="brand" aria-label="Imagem Limpa, início"><span className="brand-symbol"><ScanLine size={24} strokeWidth={2.2} /></span><span>imagem<span className="brand-light">limpa</span><span className="brand-dot">.</span></span></a>
      <nav aria-label="Navegação principal"><a className="nav-active" href="#ferramenta">Ferramenta</a><a href="#como-funciona">Como funciona</a><button onClick={() => setPrivacy(true)}>Privacidade <ArrowRight size={14}/></button></nav>
      <span className="header-status"><span className="status-dot"/> 100% no seu navegador</span>
    </header>
    <main>
      <section className="intro">
        <div className="eyebrow"><span/> MENOS DADOS. MAIS PRIVACIDADE.</div>
        <h1>Sua imagem.<br/>Só <span className="highlight">a imagem.</span></h1>
        <p>Suas fotos contam mais do que você imagina.<br className="desktop-break"/> Remova dados pessoais, sem alterar a qualidade.</p>
        <div className="intro-benefits"><span><Check size={15}/> Sem perda de qualidade</span><span><Check size={15}/> Sem enviar arquivos</span><span><Check size={15}/> Sem cadastro</span></div><div className="intro-actions"><a className="button-secondary" href="#como-funciona">Como funciona <ArrowDown size={15}/></a></div>
        <div className="intro-decoration" aria-hidden="true"><Fingerprint/></div>
      </section>

      <section className="workspace" id="ferramenta" aria-label="Remover metadados">
        <div className="tool-card">
          <div className="card-heading"><div><span className="step-label">01 / SUA IMAGEM</span><h2>Vamos deixar só o essencial.</h2></div><span className="local-tag"><LockKeyhole size={12}/> Processamento local</span></div>
          <input ref={input} type="file" className="sr-only" multiple accept="image/jpeg,image/png,image/webp" aria-label="Selecionar imagens" disabled={busy} onChange={event => { void addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }}/>
          <div className={`dropzone ${dragging ? 'is-dragging' : ''} ${entries.length ? 'compact' : ''}`} onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }} onDrop={event => { event.preventDefault(); setDragging(false); void addFiles(Array.from(event.dataTransfer.files)); }}>
            {!entries.length && <><div className="upload-art" aria-hidden="true"><div className="back-image"><FileImage/></div><div className="front-image"><ImagePlus size={32}/><span className="mini-plus">+</span></div><span className="art-spark"><Sparkles size={18}/></span></div><h3>{dragging ? 'Pode soltar. A gente cuida do resto.' : 'Arraste suas imagens para cá'}</h3><p>ou escolha os arquivos no seu dispositivo</p></>}
            <button className="button-primary" disabled={busy || !hydrated || entries.length >= MAX_BATCH_FILES} onClick={() => input.current?.click()}>{busy ? <LoaderCircle className="spin" size={17}/> : <Upload size={17}/>} {entries.length ? 'Adicionar imagens' : 'Selecionar imagens'} {!entries.length && <ArrowRight size={16}/>}</button>
            {!entries.length && <div className="file-types"><span>JPG</span><span>PNG</span><span>WEBP</span><i/> Até 50 MB por imagem</div>}
          </div>
          {busy && <div className="loading-list" role="status" aria-live="polite"><span className="loading-label"><LoaderCircle className="spin" size={14}/> Analisando imagens localmente…</span>{[0,1,2].map(item => <div className="skeleton-row" key={item}><span/><div><i/><i/></div></div>)}</div>}
          {entries.length > 0 && <div className="file-list"><div className="list-heading"><span>{entries.length} {entries.length === 1 ? 'imagem selecionada' : 'imagens selecionadas'}</span><button disabled={busy} onClick={reset}><Trash2 size={13}/> Limpar lista</button></div>{entries.map(entry => <div className={`file-row ${entry.error ? 'has-error' : ''}`} key={entry.id}>
            {entry.preview ? <img className="file-preview" src={entry.preview} alt=""/> : <div className="file-preview error-preview"><FileImage size={22}/></div>}
            <div className="file-info"><strong title={entry.file.name}>{entry.file.name}</strong><span>{formatSize(entry.file.size)} {entry.dimensions && `· ${entry.dimensions}`} {entry.result && `· ${entry.result.format.toUpperCase()}`}</span>{entry.error ? <p role="alert">{entry.error}</p> : <button className={`metadata-status ${entry.cleaned ? 'clean-status' : ''}`} onClick={() => setDetails(entry)}>{entry.cleaned ? <CheckCheck size={13}/> : <Info size={13}/>} {entry.provenance ? 'C2PA preservado · arquivo não alterado' : entry.cleaned ? 'Imagem limpa' : entry.metadata.length ? `${entry.metadata.length} bloco(s) de metadados` : 'Nenhum metadado removível'} <ChevronRight size={12}/></button>}</div>
            {entry.cleaned && entry.result && <button className="icon-button download-one" aria-label={`Baixar ${entry.file.name}`} onClick={() => { if (entry.result) save(resultBlob(entry.result), cleanFilename(entry.file.name)); }}><ArrowDownToLine size={18}/></button>}
            <button disabled={busy} className="icon-button" aria-label={`Remover ${entry.file.name}`} onClick={() => remove(entry.id)}><X size={16}/></button>
          </div>)}</div>}
          {notice && <p className="notice" role="alert">{notice}</p>}
          {successful.length > 0 && <div className="batch-summary" aria-live="polite"><div><span>Resumo do lote</span><strong>{entries.length} arquivo(s) selecionado(s)</strong></div><div><span>Processados</span><strong>{successful.length}</strong></div><div><span>Sem remoção</span><strong>{successful.filter(entry => (entry.result?.removed.length ?? 0) === 0).length}</strong></div><div><span>Com erro</span><strong>{entries.filter(entry => Boolean(entry.error)).length}</strong></div><div><span>Procedência preservada</span><strong>{entries.filter(entry => entry.provenance).length}</strong></div></div>}
          {entries.length > 0 && <div className="action-bar"><div aria-live="polite">{successful.length ? <><ShieldCheck size={17}/><span>{successful.length} imagem(ns) processada(s) · {removedCount} bloco(s) removido(s)</span></> : <><LockKeyhole size={16}/><span>Seus arquivos continuam no seu dispositivo.</span></>}</div>{pending.length > 0 ? <button className="button-primary" disabled={busy} onClick={() => void cleanAll()}>{busy ? <LoaderCircle className="spin" size={16}/> : <Sparkles size={16}/>} Remover metadados</button> : archive ? <button className="button-primary" onClick={() => save(archive, 'imagens-limpas.zip')}><ArrowDownToLine size={16}/> Baixar todas (ZIP)</button> : successful.length === 1 ? <button className="button-primary" onClick={() => { const entry = successful[0]; if (entry?.result) save(resultBlob(entry.result), cleanFilename(entry.file.name)); }}><ArrowDownToLine size={16}/> Baixar imagem limpa</button> : successful.length > 1 ? <button className="button-primary" disabled={busy} onClick={() => void cleanAll()}>Preparar ZIP</button> : null}</div>}
          <div className="tool-footnote"><ShieldCheck size={15}/><span>Nenhuma imagem sai do seu dispositivo. Nem por um segundo.</span></div>
        </div>
        <aside className="privacy-card"><div className="privacy-top"><span className="privacy-icon"><ShieldCheck size={26}/></span><span className="tiny-label">PRIVACIDADE POR PADRÃO</span></div><h2>A foto é sua.<br/>Os dados também.</h2><p>Uma imagem pode revelar onde você esteve, quando foi tirada e até qual dispositivo usou.</p><div className="privacy-items"><div><MapPin size={18}/><span><strong>Localização GPS</strong><small>Coordenadas e lugares</small></span><span className="removed-mark">{categoryStatus(removedIn(/gps|geo/i))}</span></div><div><FileImage size={18}/><span><strong>Dados EXIF</strong><small>Câmera, data e dispositivo</small></span><span className="removed-mark">{categoryStatus(removedIn(/exif|app1/i))}</span></div><div><Layers size={18}/><span><strong>XMP e IPTC</strong><small>Campos de descrição e autoria</small></span><span className="removed-mark">{categoryStatus(removedIn(/xmp|iptc/i))}</span></div><div><ShieldCheck size={18}/><span><strong>C2PA / Content Credentials</strong><small>Procedência e origem do conteúdo</small></span><span className="preserved-mark">Preservado</span></div></div><div className="preserved"><CheckCheck size={18}/><span><strong>Qualidade original preservada</strong><small>Sem recompactar. Sem alterar os pixels.</small></span></div><button onClick={() => setPrivacy(true)} className="text-link">Entenda como protegemos seus arquivos <ArrowRight size={14}/></button></aside>
      </section>
      <div className="trust-strip"><span><LockKeyhole size={17}/> Seus arquivos não são armazenados</span><span><Code2 size={17}/> Tecnologia de código aberto</span><span><ShieldCheck size={17}/> Feito para sua privacidade</span></div>
      <section className="how-section" id="como-funciona"><div className="section-heading"><div><span className="step-label">SIMPLES, DO INÍCIO AO FIM</span><h2>Três passos. Nenhum rastro extra.</h2></div><span className="section-note">Tudo acontece aqui mesmo. <ArrowDown size={15}/></span></div><div className="steps-grid"><div><span className="step-number">01</span><div><h3>Escolha suas imagens</h3><p>Arraste ou selecione uma ou várias fotos em JPG, PNG ou WebP.</p></div><Upload size={22}/></div><div><span className="step-number">02</span><div><h3>Remova os metadados</h3><p>Veja os dados encontrados e limpe os arquivos com um clique.</p></div><Sparkles size={22}/></div><div><span className="step-number">03</span><div><h3>Baixe e compartilhe</h3><p>Salve suas imagens limpas, com a mesma qualidade de antes.</p></div><ArrowDownToLine size={22}/></div></div></section>
      <section className="faq-section" id="duvidas"><div><span className="step-label">BOM SABER</span><h2>Privacidade sem<br/>ponto de interrogação.</h2><p><CircleHelp size={16}/> Respostas claras, como suas imagens.</p></div><Accordion type="single" collapsible className="faq-list"><AccordionItem value="metadata"><AccordionTrigger>O que são metadados de uma imagem?</AccordionTrigger><AccordionContent>São informações guardadas dentro do arquivo, como localização GPS, data, câmera, comentários e dados de autoria. A ferramenta identifica os blocos removíveis sem exibir ou enviar seus dados pessoais.</AccordionContent></AccordionItem><AccordionItem value="quality"><AccordionTrigger>A imagem perde qualidade?</AccordionTrigger><AccordionContent>Não. A biblioteca remove os blocos de metadados diretamente do arquivo, sem recompactar a imagem. Os pixels e os perfis de cor são preservados. Fotos que dependem da orientação EXIF podem aparecer giradas após a remoção dessa informação.</AccordionContent></AccordionItem><AccordionItem value="files"><AccordionTrigger>Meus arquivos são enviados para algum servidor?</AccordionTrigger><AccordionContent>Não. A leitura, limpeza e preparação do download acontecem no seu navegador. As imagens ficam apenas na memória desta página; ao fechar ou atualizar, a lista é descartada.</AccordionContent></AccordionItem><AccordionItem value="formats"><AccordionTrigger>Quais formatos e metadados são suportados?</AccordionTrigger><AccordionContent>JPG/JPEG, PNG e WebP, até 50 MB por imagem e 20 arquivos por lote. A limpeza abrange blocos pessoais EXIF/GPS, XMP, IPTC e comentários, conforme o formato. Credenciais C2PA são preservadas: quando detectadas, o arquivo permanece intacto para não apagar registros de procedência. GIF, HEIC, PDF, vídeo e áudio não são suportados.</AccordionContent></AccordionItem></Accordion></section>
    </main>
    <footer><a href="#" className="brand footer-brand"><ScanLine size={19}/><span>imagem<span className="brand-light">limpa</span>.</span></a><span>Sua privacidade não precisa ser complicada.</span><a href="https://github.com/AIFelixAI/metadata-remover" target="_blank" rel="noreferrer">Feito com metadata-remover <ArrowRight size={13}/></a></footer>
    <Dialog open={privacy} onOpenChange={setPrivacy}><DialogContent><DialogHeader><DialogTitle>Sua privacidade vem primeiro.</DialogTitle><DialogDescription>Transparência sobre o que acontece com suas imagens.</DialogDescription></DialogHeader><div className="dialog-copy"><p><strong>Processamento local.</strong> As imagens são lidas e limpas no seu navegador. Não há envio de arquivos nem armazenamento de fotos em servidores.</p><p><strong>Sessão temporária.</strong> Ao remover uma imagem da lista, fechar ou atualizar a página, os arquivos deixam de estar disponíveis na ferramenta. Seus originais não são alterados.</p><p><strong>Sem recompactação.</strong> Usamos a biblioteca aberta metadata-remover para remover blocos de dados e preservar os pixels e perfis de cor.</p><p><strong>Limites importantes.</strong> A remoção de EXIF pode mudar a orientação exibida. Credenciais C2PA são preservadas. Quando detectadas, o arquivo não é modificado para proteger os registros de procedência. Informações visíveis na foto e o nome do arquivo não são ocultados.</p></div></DialogContent></Dialog>
    <Dialog open={details !== null} onOpenChange={open => { if (!open) setDetails(null); }}><DialogContent><DialogHeader><DialogTitle>Metadados da imagem</DialogTitle><DialogDescription className="break-all">{details?.file.name}</DialogDescription></DialogHeader><div className="dialog-copy"><p>{details?.provenance ? 'Este arquivo contém credenciais de procedência C2PA. Para preservá-las, o arquivo não será modificado.' : details?.cleaned ? 'Os blocos abaixo foram removidos da cópia limpa.' : 'Estes blocos serão removidos. Seu arquivo original permanece intacto.'}</p>{details?.provenance ? <p className="metadata-note"><ShieldCheck size={16}/> C2PA / Content Credentials detectado e preservado. Nenhum arquivo de saída modificado foi criado.</p> : details?.metadata.length ? <div className="metadata-table">{details.metadata.map((segment, index) => <div key={`${segment.kind}-${index}`}><span>{segment.kind}</span><span>{formatSize(segment.bytes)}</span></div>)}</div> : <p>Nenhum metadado removível encontrado. Isso não garante anonimato: o conteúdo visível e o nome da imagem continuam presentes.</p>}{!details?.provenance && <p className="metadata-note"><ShieldCheck size={16}/> Os valores pessoais não são exibidos; apenas o tipo e tamanho dos blocos.</p>}</div></DialogContent></Dialog>
  </div>;
}
