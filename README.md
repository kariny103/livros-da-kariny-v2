# 📚 Livros da Kariny

Biblioteca pessoal de livros **PDF** e **EPUB** que roda no seu próprio computador.
Organize seus livros, leia direto no navegador, acompanhe onde parou e faça marcações e anotações.

Tudo fica salvo localmente. O servidor só aceita conexões do próprio computador (`127.0.0.1`).

## Como abrir

1. Dê dois cliques em **`Abrir Minha Biblioteca.bat`** (ou no atalho *Minha Biblioteca* na área de trabalho).
2. O navegador abre sozinho em <http://localhost:8765/>.
3. Para fechar o aplicativo, feche a janela preta do terminal.

Requisito: **Python 3** instalado e disponível no PATH (comando `python`). Não precisa instalar nenhum pacote.

## 📱 Versão para celular

A pasta `app-celular/` tem uma versão que pode ser instalada no celular (Android e iPhone) e funciona sem internet.
Veja o passo a passo em **[COMO INSTALAR NO CELULAR.md](COMO%20INSTALAR%20NO%20CELULAR.md)**.

## Funcionalidades

- **Adicionar livros**: arraste arquivos para a janela, escolha do computador, cole um link de download ou importe da pasta *Downloads*.
- **Organização**: abas *Todos / Não lidos / Lendo / Lidos*, busca por título ou autor e ordenação.
- **Leitor**: zoom (PDF), tamanho da letra (EPUB), temas claro, sépia e escuro, sumário e barra de progresso.
- **Marcações**: grifar, sublinhar, escolher cores e escrever anotações.
- **Continuar lendo**: lembra a página em que você parou em cada livro.

## Estrutura de pastas

```
MinhaBiblioteca/
├── Abrir Minha Biblioteca.bat   # inicia o app (atalho da área de trabalho aponta para cá)
├── server.py                    # servidor local em Python (API + arquivos)
├── README.md
├── MinhaBiblioteca.code-workspace  # abra este arquivo para trabalhar no projeto pelo VS Code
├── web/                         # interface (o que aparece no navegador)
│   ├── index.html
│   ├── app.js
│   ├── styles.css
│   └── lib/                     # bibliotecas de terceiros
│       ├── pdf.min.js           #   PDF.js: leitura de PDF
│       ├── pdf.worker.min.js
│       ├── epub.min.js          #   epub.js: leitura de EPUB
│       └── jszip.min.js         #   usado pelo epub.js
└── acervo/                      # SEUS DADOS (faça backup desta pasta)
    ├── livros/                  # os arquivos PDF/EPUB
    ├── capas/                   # capas geradas (.jpg)
    └── dados/
        ├── biblioteca.json      # status, onde parou, marcações, configurações
        └── locais/              # índice de páginas dos EPUBs (cache)
```

As pastas de `acervo/` são criadas automaticamente na primeira execução.

## Backup

Para guardar ou levar sua biblioteca para outro computador, copie a pasta **`acervo/`** inteira.
Para restaurar, coloque-a de volta dentro de `MinhaBiblioteca/`.

## Para desenvolvedores

- Porta: `8765` (constante `PORT` em `server.py`).
- Rodar sem abrir o navegador: defina a variável de ambiente `MB_SEM_NAVEGADOR=1`.
- As URLs `/livros/…`, `/capas/…` e `/dados/locais/…` são mapeadas para as pastas de `acervo/`. Todo o resto é servido de `web/`.

| Rota | Método | O que faz |
|---|---|---|
| `/api/biblioteca` | GET / POST | Lê ou salva `biblioteca.json` |
| `/api/upload?nome=…` | POST | Recebe um arquivo PDF/EPUB |
| `/api/baixar` | POST | Baixa um livro a partir de um link (`{"url": …}`) |
| `/api/downloads` | GET | Lista PDFs/EPUBs da pasta Downloads |
| `/api/importar` | POST | Copia um arquivo da pasta Downloads (`{"caminho": …}`) |
| `/api/capa?id=…` | POST | Salva a capa de um livro |
| `/api/locais?id=…` | POST | Salva o índice de páginas de um EPUB |
| `/api/excluir` | POST | Remove o livro, a capa e o cache |
