# Daily Agenda

*[Read in English](README.md)*

Faz as notas diárias funcionarem como **agenda**, sem deixar de ser notas.
Os compromissos ficam no próprio texto da nota do dia; o plugin só os lê e os mostra.

## Como escrever um compromisso

Qualquer item de lista que **começa com um horário**, dentro de uma nota diária:

```markdown
## Agenda
- [ ] Pagar conta de luz
- [ ] 09:00 | Reunião com a equipe
- [ ] 12:00 - 13:00 | Almoço com a Ana
- [x] 18:00 | Academia
```

É neste formato que o plugin grava: `início - fim | texto`, `início | texto`, ou só o texto quando não há horário. Ele também entende o formato antigo, sem a barra (`09:00-10:00 Texto`, `9h30 Texto`).

- Funciona com `HH:mm` ou `9h30` (sempre 24h), com ou sem checkbox, e com horário de fim opcional (`14:00-15:30`).
- **Sem horário:** qualquer checkbox (`- [ ]`) dentro da seção `## Agenda` que não comece com hora vira um compromisso do dia (aparece como "Dia todo", antes dos que têm hora, e não gera lembrete):

  ```markdown
  ## Agenda
  - [ ] Pagar conta de luz
  - [ ] 09:00 | Reunião
  ```
- O resto da nota é texto normal e o plugin não mexe nele.
- **Suas anotações:** o resto continua sendo nota. Tópicos sem checkbox (`- texto`) nunca viram compromisso do dia nem tarefa.
- **Tarefas:** checkboxes sem horário sob `## Tarefas` viram tarefas do dia, com lista própria no painel.
- **Outros títulos:** `Day planner` também é lido como agenda, e `A fazer`, `Tasks` e `To do` como tarefas. Dá para mudar esses nomes nas configurações.
- Por padrão, qualquer checkbox com horário em qualquer parte da nota conta. Se quiser, nas configurações dá para ler **só os itens que estão sob o título `## Agenda`**.

## O que o plugin faz

- **Painel lateral "Agenda"** (ícone de calendário na barra lateral, ou o comando *Abrir agenda*):
  - calendário do mês, com pontinhos nos dias que têm compromissos;
  - os compromissos do dia selecionado: clique para ir até a linha na nota, ou marque o checkbox para concluir;
  - uma lista dos **próximos N dias**;
  - o compromisso que está acontecendo agora fica em verde, o próximo fica destacado e os que já passaram ficam apagados;
  - clique duplo num dia abre a nota dele (e cria a nota se ela ainda não existir).
- **Comando "Adicionar compromisso"**: abre uma janela para preencher o título, o dia, o horário em 24h (aceita `14:30`, `9h`, `0930`…) e a repetição. Use **Dia todo** para um compromisso sem hora. A linha é inserida sob `## Agenda`, **em ordem de horário**. Se a nota do dia não existir, ela é criada com o seu template de nota diária.
- **Compromissos recorrentes**: na mesma janela, escolha *Repetir*. As opções são todo dia, dias úteis (seg–sex), semanal (você escolhe os dias da semana) ou mensal, sempre "a cada N" dias, semanas ou meses. A série termina depois de N vezes ou numa data. Antes de confirmar, a janela mostra quantos dias serão gerados e quantas notas diárias novas serão criadas. O plugin cria as notas que faltam e insere o compromisso em cada uma.
  - Cada ocorrência é uma linha comum na nota do dia, então dá para editar, mover ou apagar uma ocorrência sem afetar as outras.
  - Se uma nota já tem um compromisso com o mesmo horário e o mesmo título, ele não é duplicado. Assim, dá para rodar a mesma série de novo para estender o período.
  - Na recorrência mensal, se o mês não tiver o dia (por exemplo, dia 31), o compromisso vai para o último dia do mês.
  - O limite é de 366 datas por vez.
- **Excluir compromissos e séries**: passe o mouse sobre um compromisso no painel e clique na lixeira, ou clique com o botão direito e escolha *Excluir…*. Dentro de uma nota diária, use o comando *Excluir compromisso (ou toda a série) da linha atual*. Você pode excluir:
  - **todas as ocorrências**: todo compromisso com o mesmo título e o mesmo horário, em qualquer dia;
  - **desta data em diante**;
  - **só esta**.

  Os sub-itens do compromisso saem junto. As notas diárias que ficarem vazias (só títulos ou o conteúdo do template) podem ir para a lixeira; essa opção vem ligada.
- **Lembretes**: um aviso no Obsidian, e uma notificação do sistema se você permitir, X minutos antes de cada compromisso de hoje que ainda não foi concluído.
- **Bloco embutível**: escreva isto em qualquer nota (por exemplo, na nota de hoje ou numa página inicial):

  ````markdown
  ```agenda
  dias: 14
  ```
  ````

## Configurações

| Opção | Padrão |
|---|---|
| Idioma | automático: segue o Obsidian (inglês ou português) |
| Pasta e formato das notas diárias | vêm do plugin nativo *Notas diárias* |
| Título da seção | `Agenda` |
| Outros títulos de agenda | `Day planner` |
| Título das tarefas | `Tarefas` ou `Tasks`, conforme o idioma |
| Outros títulos de tarefas | `Tasks, To do, Tarefas, A fazer` |
| Ler só dentro da seção | desligado |
| Mostrar concluídos | ligado |
| Dias em "Próximos" | 7 |
| Lembretes / antecedência | ligado, 10 min |

## Instalação

- **Pelo Obsidian:** vá em *Configurações → Plugins da comunidade → Procurar*, busque **Daily Agenda** e instale.
- **Manual:** copie `main.js`, `manifest.json` e `styles.css` da [última versão](../../releases/latest) para `<cofre>/.obsidian/plugins/daily-agenda/`. Depois ative o plugin em *Plugins da comunidade*.

## Licença

[MIT](LICENSE)
