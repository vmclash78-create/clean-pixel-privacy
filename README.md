# Pixel Foundry — by Source Foundry

Ferramenta de privacidade para imagens JPG/JPEG, PNG e WebP. A inspeção e o processamento acontecem localmente no navegador; os arquivos não são enviados para um servidor.

## Segurança aplicada\n\n- Validação da assinatura binária JPEG, PNG e WebP antes de processar o conteúdo.\n- Limite de 50 MB por arquivo e 20 imagens por lote.\n- Cabeçalhos HTTP de proteção: nosniff, anti-iframe, política de referência restritiva, permissões de recursos desativadas e isolamento de origem.\n- Processamento local; arquivos com credenciais C2PA detectadas são preservados integralmente.\n- A aplicação não é antivírus e não declara arquivos como livres de malware.\n\n## Comportamento de limpeza

- Remove metadados compatíveis de EXIF/GPS, XMP, IPTC e comentários sem recompactar os pixels.
- Mantém perfis de cor e dados de imagem não removidos pelo processador.
- Se detectar credenciais de procedência C2PA / Content Credentials, preserva o arquivo original integralmente e não gera uma cópia modificada.
- Não verifica a autenticidade de assinaturas C2PA e não remove informações visíveis nos pixels, nomes de arquivos ou marcas d'água.
- Limites atuais: 50 MB por imagem e 20 imagens por fila.

A implementação de baixo nível utiliza o pacote npm `metadata-remover`. O nome da dependência é detalhe técnico e não é exibido como crédito na interface.

## Marca\n\nProduto da família Source Foundry.\n\n## Aplicação

- Aplicação publicada: https://clean-pixel-privacy.lovable.app
- Projeto Lovable: https://lovable.dev/projects/c75dadb9-517e-4e6d-8fd5-5a62b6465861

## Desenvolvimento

Requer Bun e Node.js compatível com as dependências do projeto.

```sh
bun install --frozen-lockfile
bun run dev
```

## Verificações

```sh
bun run test
bun run lint
bun run build
```

O GitHub Actions executa essas três verificações em pushes e pull requests para `main`.
