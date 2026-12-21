// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// File Lens is distributed under the MIT License, permitting use,
// modification, redistribution, and commercial application, subject to
// preservation of the original copyright and license notices; attribution
// to File Lens by Randy Vickers is encouraged.
// See the LICENSE file.
// ============================================================
import type { Language } from './language';

const column = { de: 0, es: 1, 'pt-BR': 2, fr: 3, it: 4, pl: 5, 'zh-CN': 6, ja: 7, ru: 8 } as const;
export const captions: Record<string, [string, string, string, string, string, string, string, string, string]> = {
  "Investigation": ["Untersuchung", "Investigación", "Investigação", "Enquête", "Indagine", "Badanie", "调查", "調査", "Исследование"],
  "Report written by File Lens": ["Bericht erstellt mit File Lens", "Informe generado por File Lens", "Relatório gerado pelo File Lens", "Rapport créé par File Lens", "Rapporto creato da File Lens", "Raport wygenerowany przez File Lens", "报告由 File Lens 生成", "レポート作成元 File Lens", "Отчёт создан в File Lens"],
  "Path": ["Pfad", "Ruta", "Caminho", "Voie", "Sentiero", "Ścieżka", "路径", "パス", "Путь"],
  "Size": ["Größe", "Tamaño", "Tamanho", "Taille", "Dimensione", "Rozmiar", "大小", "サイズ:", "Размер"],
  "What it is": ["Beschreibung", "Descripción", "O que é isso?", "Ce que c'est", "Che cosa è", "Co to jest?", "这是什么?", "それが何であるか", "Что это такое"],
  "Brief": ["Auftrag", "Objetivo del análisis", "Breve.", "Bref", "Breve", "Krótki", "简 况", "新着情報", "Короткий"],
  "No brief written.": ["Kein Auftrag erfasst.", "No se ha definido el objetivo.", "Nenhum resumo escrito.", "Pas de bref écrit.", "Nessun breve scritto.", "Nie napisano tego.", "无短文.", "簡単な記述はありません。", "Ни одного краткого написания."],
  "Findings": ["Ergebnisse", "Hallazgos", "Resultados", "Résultats", "Risultati", "Wyniki", "发现", "調査結果", "Результаты"],
  "No findings recorded.": ["Keine Ergebnisse erfasst.", "No hay hallazgos registrados.", "Nenhuma descoberta registrada.", "Aucune constatation n'a été enregistrée.", "Nessun risultato registrato.", "Nie zarejestrowano żadnych wyników.", "没有结果记录。", "調査結果は記録されません。", "Выводов не зафиксировано."],
  "evidence": ["Beleg", "evidencia", "Evidências", "Éléments de preuve", "Prove", "Dowody", "证据", "証拠", "Свидетельства"],
  "source": ["Quelle", "origen", "Fonte", "Source", "fonte", "źródło", "来源", "ソース", "источник"],
  "not in this report": ["nicht in diesem Bericht", "fuera de este informe", "Não neste relatório.", "Pas dans le présent rapport", "non in questa relazione", "nie znajduje się w niniejszym sprawozdaniu", "本报告未提及", "このレポートではなかった", "Не в этом докладе"],
  "Open questions": ["Offene Fragen", "Preguntas pendientes", "Perguntas abertas.", "Questions ouvertes", "Domande aperte", "Pytania otwarte", "未决问题", "よくある質問", "Открытые вопросы"],
  "None.": ["Keine.", "Ninguna.", "Nenhuma.", "Aucune.", "Nessuno.", "Brak", "无。", "なし。", "Ни одного."],
  "would be settled by": ["zu klären durch", "se resolvería con", "seria resolvido por", "serait réglé par", "sarebbe stato risolto", "będzie rozliczany przez", "将由", "解決する", "будет урегулирован путем"],
  "Answered questions": ["Beantwortete Fragen", "Preguntas respondidas", "Perguntas respondidas.", "Réponses aux questions", "Domande e risposte", "Odpowiedzi na pytania", "回答的问题", "回答の質問", "Ответы на вопросы"],
  "Ideas tested": ["Geprüfte Hypothesen", "Hipótesis probadas", "Idéias testadas.", "Idées testées", "Idee testate", "Testowane pomysły", "想法测试", "アイデアテスト", "Проверенные идеи"],
  "prediction": ["Vorhersage", "predicción", "Previsão", "prévision", "previsione", "przewidywanie", "预测", "予測", "предсказание"],
  "for": ["dafür", "a favor", "para", "pour", "per", "zamiast", "(单位:千美元)", "のための", "для"],
  "against": ["dagegen", "en contra", "contra", "contre", "contro", "przeciw", "反对", "対比", "против"],
  "Plan": ["Plan", "Plan", "Plano.", "Plan", "Piano", "Plan", "计划", "プラン", "План"],
  "Handoff": ["Übergabe", "Entrega", "Demissão.", "Remise", "Manifestazione", "Przekazywanie", "发牌", "ハンドオフ", "Увольнение"],
  "Evidence": ["Belege", "Evidencias", "Evidências", "Éléments de preuve", "Prove", "Dowody", "证据", "証拠", "Свидетельства"],
  "Observation": ["Beobachtung", "Observación", "Observação.", "Observation", "Osservazione", "Obserwacja", "意 见", "展望", "Наблюдение"],
  "Source": ["Quelle", "Origen", "Fonte", "Source", "Fonte", "Źródło", "来源", "ソース", "Источник"],
  "Operation": ["Vorgang", "Operación", "Operação", "Fonctionnement", "Operazione", "Działanie", "行动", "業務内容", "Операция"],
  "screen": ["Bildschirm", "pantalla", "tela", "écran", "schermata", "ekran", "个界面", "画面", "экран"],
  "screens": ["Bildschirme", "pantallas", "telas", "écrans", "schermate", "ekranów", "个界面", "画面", "экранов"],
  "step": ["Schritt", "paso", "Passo", "étape", "passo", "krok", "步骤", "ステップステップ", "шаг"],
  "steps": ["Schritte", "pasos", "Passos", "étapes", "passi", "kroki", "步骤", "ステップステップ", "шаг"],
  "recorded step": ["aufgezeichneter Schritt", "paso registrado", "etapa gravada", "étape enregistrée", "passaggio registrato", "zarejestrowany krok", "个已记录步骤", "件の記録済みステップ", "записанный шаг"],
  "recorded steps": ["aufgezeichnete Schritte", "pasos registrados", "etapas gravadas", "étapes enregistrées", "passaggi registrati", "zarejestrowanych kroków", "个已记录步骤", "件の記録済みステップ", "записанных шагов"],
  "request": ["Anfrage", "solicitud", "solicitação", "requête", "richiesta", "żądanie", "个请求", "件のリクエスト", "запрос"],
  "requests": ["Anfragen", "solicitudes", "solicitações", "requêtes", "richieste", "żądań", "个请求", "件のリクエスト", "запросов"],
  "host": ["Host", "servidor", "servidor", "hôte", "host", "host", "台主机", "ホスト", "хост"],
  "hosts": ["Hosts", "servidores", "servidores", "hôtes", "host", "hostów", "台主机", "ホスト", "хостов"],
  "back-end call": ["Backend-Aufruf", "llamada al servidor", "chamada ao servidor", "appel au serveur", "chiamata al server", "wywołanie serwera", "次后端调用", "件のバックエンド呼び出し", "обращение к серверу"],
  "back-end calls": ["Backend-Aufrufe", "llamadas al servidor", "chamadas ao servidor", "appels au serveur", "chiamate al server", "wywołań serwera", "次后端调用", "件のバックエンド呼び出し", "обращений к серверу"],
  "screenshot": ["Bildschirmfoto", "captura", "captura de tela", "capture d’écran", "schermata acquisita", "zrzut ekranu", "张截图", "枚のスクリーンショット", "снимок экрана"],
  "screenshots": ["Bildschirmfotos", "capturas", "capturas de tela", "captures d’écran", "schermate acquisite", "zrzutów ekranu", "张截图", "枚のスクリーンショット", "снимков экрана"],
  "CSS file": ["CSS-Datei", "archivo CSS", "Arquivo CSS", "Fichier CSS", "File CSS", "Plik CSS", "CSS 文件", "CSSファイル", "Файл CSS"],
  "CSS files": ["CSS-Dateien", "archivos CSS", "arquivos CSS", "fichiers CSS", "file CSS", "plików CSS", "个 CSS 文件", "個の CSS ファイル", "файлов CSS"],
  "rule": ["Regel", "regla", "Regra.", "règle", "regola", "reguła", "规则", "ルール", "правило"],
  "rules": ["Regeln", "reglas", "Regras.", "règles", "regole", "zasady", "规则", "ルール", "правила"],
  "colour": ["Farbe", "color", "cor", "couleur", "colore", "barwa", "颜色", "色彩色", "цвет"],
  "colours": ["Farben", "colores", "Cores", "couleurs", "colori", "barwniki", "颜色", "色彩色", "цвета"],
  "screen-size rule": ["Bildschirmregel", "regla de tamaño de pantalla", "Regra do tamanho da tela", "règle de taille d'écran", "regola di dimensione dello schermo", "reguła wielkości ekranu", "屏幕大小规则", "スクリーンサイズの規則", "правило размера экрана"],
  "screen-size rules": ["Bildschirmregeln", "reglas de tamaño de pantalla", "Regras do tamanho da tela", "règles de taille d'écran", "regole di dimensione dello schermo", "Zasady dotyczące rozmiaru ekranu", "屏幕大小规则", "スクリーンサイズのルール", "Правила размера экрана"],
  "styled class": ["formatierte Klasse", "clase con estilo", "Classe de estilo", "classe de style", "classe di stile", "klasa stylowa", "样式类", "スタイルクラス", "стильный класс"],
  "styled classes": ["formatierte Klassen", "clases con estilo", "Aulas de estilo", "classes de style", "classi di stile", "klasy stylizowane", "样式类", "スタイルクラス", "стильные классы"],
  "characters": ["Zeichen", "caracteres", "caracteres", "caractères", "caratteri", "znaków", "个字符", "文字", "символов"],
  "character": ["Zeichen", "carácter", "caractere", "caractère", "carattere", "znak", "个字符", "文字", "символ"],
  "Opened": ["Geöffnet", "Abrió", "Abrido.", "Ouvert", "Aperto", "Otwarty", "已打开", "営業終了", "Открыто"],
  "Pressed": ["Angeklickt", "Pulsó", "Pressionado.", "Appuié", "Pressato", "Wyciskane", "已按键", "プレス", "нажимать"],
  "Typed into": ["Eingabe in", "Escribió en", "Datilografado em", "Dactylographie", "Tipologia in", "Wpisany do", "已输入", "にタイプされる", "Введен в"],
  "Pressed the key": ["Taste gedrückt", "Pulsó la tecla", "Apertei a chave.", "Appuyez sur la touche", "Premiato il tasto", "Wcisnąłem klucz.", "按键了", "キーを押す", "Нажатие клавиши"],
  "Scrolled": ["Gescrollt", "Se desplazó", "Escavando", "Écrasés", "Scorrelato", "Przewijane", "滚动", "スクロール", "прокрученный"],
  "Sent the form": ["Formular gesendet", "Envió el formulario", "Enviei o formulário.", "Envoyé le formulaire", "Inviare il modulo", "Wysłanie formularza", "发送表单", "フォームに送信する", "Прислал форму"],
  "Pointed at": ["Mauszeiger auf", "Apuntó a", "Apontado para", "Pointé à", "Indicato a", "Wyznaczony na", "指着", "でポイント", "Направлено на"],
  "Did": ["Aktion", "Acción", "Fez.", "C'est vrai", "L'ho fatto.", "Czy", "已经", "先生", "Сделал"],
  "appeared": ["erschienen", "apareció", "Apareceu", "est apparu", "apparito", "Pojawił się", "出现", "出演者", "появившийся"],
  "Application report": ["Anwendungsbericht", "Informe de aplicación", "Relatório do aplicativo", "Rapport d’application", "Rapporto sull’applicazione", "Raport aplikacji", "应用报告", "アプリケーションレポート", "Отчёт о приложении"],
  "to": ["an", "a", "para", "vers", "a", "do", "至", "宛先", "к"],
  "and": ["und", "y", "e", "et", "e", "i", "和", "と", "и"],
  "What could not be tied together": ["Fehlende Zuordnungen", "Elementos sin vincular", "O que não poderia ser amarrado juntos", "Ce qui ne pouvait pas être lié ensemble", "Che cosa non potrebbe essere legato insieme", "Co nie może być związane razem", "无法连接在一起的东西", "一緒に縛られることができないもの", "Что нельзя было связать воедино"],
  "Screens": ["Bildschirme", "Pantallas", "Telas", "Écrans", "Schermate", "Ekrany", "界面", "画面", "Экраны"],
  "Address": ["Adresse", "Dirección", "Endereço", "Adresse", "Indirizzo", "Adres", "地址", "郵便番号", "Адрес"],
  "From": ["Quelle", "Origen", "De...", "À partir", "Da", "Od", "从", "詳しくはこちら", "из"],
  "Headings": ["Überschriften", "Encabezados", "Cabeçalhos", "Rubriques", "Headings", "Nagłówki", "标题", "見出し", "Заголовки"],
  "Buttons": ["Schaltflächen", "Botones", "Botões.", "Boutons", "Pulsanti", "Przyciski", "按钮", "ボタン", "Кнопки"],
  "Form": ["Formular", "Formulario", "Forma", "Formulaire", "Forma", "Formularz", "表单", "フォーム", "форма"],
  "sent as": ["gesendet als", "enviado como", "Enviado como", "envoyé comme", "inviato come", "wysłany jako", "发送日期", "送信する", "посланный как"],
  "not seen being sent": ["kein Versand beobachtet", "no se observó el envío", "Não visto sendo enviado.", "non vu envoyé", "non visto essere stato inviato", "nie widziana jako wysłana", "未见发送", "送信されていない", "Не замечено отправленным"],
  "Style sheet": ["Stylesheet", "Hoja de estilos", "Folha de estilo", "Feuille de style", "Foglio di stile", "Arkusz stylu", "样式表", "スタイルシート", "Стиль листовки"],
  "matched by shared classes": ["über gemeinsame Klassen zugeordnet", "vinculada por clases compartidas", "Parecido por aulas compartilhadas.", "jumelé à des classes partagées", "abbinato a classi condivise", "dopasowane do klas współdzielonych", "由共享类别匹配", "共有クラスでマッチする", "Совместимые с общими классами"],
  "fonts": ["Schriftarten", "fuentes", "fontes", "polices", "fonts", "czcionki", "字体", "フォント", "шрифты"],
  "Classes": ["Klassen", "Clases", "Aulas", "Classes", "Classi", "Klasy", "类", "レッスン", "Классы"],
  "used on this screen": ["hier verwendet und formatiert", "usadas aquí con estilo", "usado nesta tela.", "utilisé sur cet écran", "usato su questo schermo", "używane na tym ekranie", "用于此屏幕", "この画面で使用", "Используется на этом экране"],
  "not used here": ["hier nicht verwendet", "sin usar aquí", "Não é usado aqui.", "non utilisé ici", "non utilizzato qui", "nieużywane w tym miejscu", "此处未使用", "ここまで使用しない", "Не используется здесь"],
  "Loads": ["Lädt", "Carga", "Carregar.", "Charges", "Carico", "Ładunki", "装入", "ロード", "Загрузка"],
  "from": ["von", "de", "De...", "de", "da", "od", "从", "から", "из"],
  "Back-end calls": ["Backend-Aufrufe", "Llamadas al servidor", "Chamadas de back-end", "Appels en arrière-plan", "Chiamate di back-end", "Rozmowy typu back- end", "后端通话", "バックエンドコール", "Обратные звонки"],
  "more": ["weitere", "más", "Mais.", "plus", "di più", "więcej", "更多( E)", "もっと詳しく", "больше"],
  "Screenshots": ["Bildschirmfotos", "Capturas", "Imagens.", "Captures d'écran", "Schermate", "Zrzut ekranu", "截图", "スクリーンショット", "Скриншоты"],
  "Recorded steps here": ["Aufgezeichnete Schritte", "Pasos registrados aquí", "Passos gravados aqui", "Étapes enregistrées ici", "Passi registrati qui", "Nagrane kroki tutaj", "这里录制的步数", "記録された手順はこちら", "Записанные шаги здесь"],
  "What the user did": ["Benutzeraktionen", "Acciones del usuario", "O que o usuário fez", "Ce que l'utilisateur a fait", "Che cosa l'utente ha fatto", "Co zrobił użytkownik", "用户做了什么", "ユーザが何をしたか", "Что сделал пользователь"],
  "on": ["auf", "en", "em", "sur", "su", "na", "在", "対象", "на"],
  "Set off": ["Ausgelöst", "Generó", "Decolar.", "Démarrage", "Impostazione", "Start", "起飞吧", "設定オフ", "Выключать"],
  "Screenshot after it": ["Bildschirmfoto danach", "Captura posterior", "Imagem depois disso.", "Capture d'écran après", "Schermata dopo di esso", "Zrzut ekranu po nim", "之后的屏幕截图", "スクリーンショットを撮った後", "Скриншоты после него"],
  "Call": ["Aufruf", "Llamada", "Chame.", "Appeler", "Chiamata", "Zawołaj", "调用", "お電話でのお問い合わせ", "Звони."],
  "Times": ["Anzahl", "Veces", "Tempos", "Heures", "Times", "Czasy", "时间", "タイムス", "Время"],
  "Steps": ["Schritte", "Pasos", "Passos", "Étapes", "Passi", "Kroki", "步骤", "ステップ", "Шаги"],
  "Hosts": ["Hosts", "Servidores", "Anfitriões", "Hôtes", "Host", "Hosty", "主机", "ホスト", "Хозяева"],
  "external": ["extern", "externo", "externo", "externe", "esterno esterno", "zewnętrzne", "外部", "外部リンク", "внешний"],
  "order only (this recording has no times)": ["nur Reihenfolge ohne Zeitangaben", "solo orden, sin marcas de tiempo", "Ordem apenas (esta gravação não tem horários)", "commande seulement (ce disque n'a pas de temps)", "solo ordine (questa registrazione non ha tempi)", "tylko kolejność (to nagranie nie ma czasu)", "仅命令( 此记录没有时间)", "注文のみ(この録画は時間がありません)", "только заказ (у этой записи нет времени)"],
  "the page load the recording says it led to": ["laut Aufzeichnung geladene Seite", "carga de página indicada en la grabación", "A página carrega a gravação diz que levou a", "la page charge l'enregistrement dit qu'il a conduit à", "la pagina carica la registrazione dice che ha portato a", "strona załadowana nagranie mówi, że doprowadziło to do", "记录的页面上写着:", "ページの読み込みの記録は、それがにつながると言います", "Загрузка страницы запись говорит, что это привело к"],
  "requests started from the step until the next step": ["Anfragen bis zum nächsten Schritt", "solicitudes hasta el paso siguiente", "Os pedidos começaram desde o passo até o próximo passo.", "les demandes ont commencé de l'étape jusqu'à l'étape suivante", "le richieste sono iniziate dal passaggio fino al passo successivo", "wnioski rozpoczęte od etapu do następnego kroku", "请求从该步骤开始到下一个步骤", "次のステップまで、ステップから始まるリクエスト", "Запросы начинались от этапа до следующего шага."],
  "No network recording was given, so screens show no requests and steps show no calls.": ["Keine Netzwerkaufzeichnung vorhanden. Anfragen und Aufrufe fehlen.", "Sin registro de red, las pantallas no muestran solicitudes ni los pasos muestran llamadas.", "Nenhuma gravação de rede foi dada, então telas não mostram pedidos e passos não mostram chamadas.", "Aucun enregistrement réseau n'a été donné, de sorte que les écrans n'affichent aucune requête et les étapes ne montrent aucun appel.", "Nessuna registrazione di rete è stata data, quindi le schermate non mostrano richieste e i passaggi non mostrano chiamate.", "Nie podano zapisu sieciowego, więc ekrany nie pokazują żadnych żądań, a kroki nie pokazują żadnych połączeń.", "没有给出网络录音,所以屏幕显示没有请求,步骤显示没有呼叫.", "ネットワークの録画が与えられていないので、画面はリクエストや手順は何も表示されません。", "Запись сети не была предоставлена, поэтому экраны не показывают никаких запросов, а шаги не показывают никаких звонков."],
  "The recorded steps have no times, so the calls each step made cannot be told apart; only navigation is tied to its page load.": ["Den Schritten fehlen Zeitangaben. Nur Seitenwechsel lassen sich zuordnen.", "Los pasos no tienen marcas de tiempo. Solo se puede vincular la navegación a la carga de página.", "Os passos gravados não têm horários, então as chamadas feitas a cada passo não podem ser separadas; apenas a navegação está ligada à carga de sua página.", "Les étapes enregistrées n'ont pas de temps, de sorte que les appels de chaque étape ne peuvent pas être dits séparément; seule la navigation est liée à sa charge de page.", "I passaggi registrati non hanno tempi, quindi le chiamate ogni passo fatto non possono essere disattese; solo la navigazione è legata al suo carico di pagina.", "Zapisane kroki nie mają czasów, więc nie można rozróżnić połączeń każdego kroku; tylko nawigacja jest przywiązana do jego obciążenia strony.", "所记录的步数没有时间,因此每个步骤的调用不能分开分;只有导航被绑在它的页面负载上.", "記録された手順は時間がないため、各ステップの呼び出しは離脱できません。ナビゲーションのみがページの読み込みに結び付けられます。", "Записанные шаги не имеют времени, поэтому вызовы на каждом шаге не могут быть разделены; только навигация привязана к загрузке страницы."],
  "The network recording has no times, so steps could not be tied to requests.": ["Ohne Zeitangaben in der Netzwerkaufzeichnung lassen sich Schritte keinen Anfragen zuordnen.", "El registro de red no tiene marcas de tiempo para vincular pasos con solicitudes.", "A gravação da rede não tem tempo, então os passos não podem ser ligados a pedidos.", "L'enregistrement réseau n'a pas de temps, de sorte que les étapes ne peuvent pas être liées aux demandes.", "La registrazione di rete non ha tempi, quindi i passaggi non potrebbero essere legati alle richieste.", "Nagrywanie sieciowe nie ma czasu, więc kroki nie mogły być powiązane z żądaniami.", "网络录制没有时间,因此步骤不能与请求挂钩.", "ネットワークの録画には時間がありませんので、リクエストに縛らないようにしてください。", "Запись сети не имеет времени, поэтому шаги не могут быть привязаны к запросам."],
  "Target": ["Ziel", "Objetivo", "Alvo", "Cible", "Obiettivo", "Cel", "目标", "対象", "Объект"],
  "Question": ["Frage", "Pregunta", "Pergunta", "Question", "Domanda", "Pytanie", "问题", "質問", "Вопрос"],
  "Analysts": ["Analysten", "Analistas", "Analistas", "Analystes", "Analisti", "Analitycy", "分析人员", "分析担当", "Аналитики"],
  "Date": ["Datum", "Fecha", "Data.", "Date", "Data", "Data", "日期", "日程安排", "Дата"],
  "Joint Analysis": ["Gemeinsame Analyse", "Análisis conjunto", "Análise conjunta", "Analyse conjointe", "Analisi congiunta", "Wspólna analiza", "联合分析", "共同分析", "Совместный анализ"],
  "Both analysts approved this report.": ["Beide Analysten haben diesem Bericht zugestimmt.", "Ambos analistas aprobaron este informe.", "Os dois analistas aprovaram este relatório.", "Les deux analystes ont approuvé ce rapport.", "Entrambi gli analisti hanno approvato il rapporto.", "Obaj analitycy zatwierdzili raport.", "两位分析员均已批准本报告。", "両方の分析担当がこのレポートを承認しました。", "Оба аналитика одобрили этот отчёт."],
  "did not approve this report.": ["hat diesem Bericht nicht zugestimmt.", "no aprobó este informe.", "não aprovou este relatório.", "n’a pas approuvé ce rapport.", "non ha approvato il rapporto.", "nie zatwierdził raportu.", "未批准本报告。", "はこのレポートを承認しませんでした。", "не одобрил этот отчёт."],
  "Its objections are listed at the end.": ["Die Einwände stehen am Ende.", "Las objeciones figuran al final.", "Suas objeções estão listadas no final.", "Ses objections sont énumérées à la fin.", "Le sue obiezioni sono elencate alla fine.", "Jego zastrzeżenia są wymienione na końcu.", "其反对意见列于末尾。", "そのオブジェクトは、最後にリストされます。", "Его возражения перечислены в конце."],
  "Objections from": ["Einwände von", "Objeciones de", "Objeções de", "Objections de", "Obiezioni da", "Sprzeciw wobec", "反对来自:", "オブジェクトから", "возражений от"],
  "Agreement between two AIs is not proof. Check each finding against the evidence it cites.": ["Übereinstimmung zweier KI-Systeme ist kein Beweis. Prüfen Sie die Belege für jedes Ergebnis.", "Que dos sistemas de IA coincidan no demuestra que tengan razón. Compruebe cada conclusión con las evidencias citadas.", "A concordância entre duas IAs não é prova. Confira as evidências de cada resultado.", "L’accord de deux IA ne constitue pas une preuve. Vérifiez les sources de chaque conclusion.", "L’accordo tra due IA non è una prova. Verifica le prove citate per ogni risultato.", "Zgodność dwóch modeli AI nie jest dowodem. Sprawdź dowody dla każdego wniosku.", "两个 AI 意见一致并不能证明结论正确。请核实每项结论引用的证据。", "2 つの AI の一致は証明ではありません。各結果の根拠を確認してください。", "Согласие двух ИИ не является доказательством. Проверьте основания каждого вывода."],
  "Both first answers, both reviews and the approval reply are saved beside this report": ["Beide Erstantworten, beide Prüfungen und die Entscheidung stehen neben diesem Bericht", "Las dos respuestas iniciales, las dos revisiones y la decisión se guardan junto al informe", "Ambas as primeiras respostas, ambas as críticas e a resposta de aprovação são salvas ao lado deste relatório.", "Les deux premières réponses, les deux examens et la réponse d'approbation sont sauvegardés à côté du présent rapport", "Entrambe le prime risposte, entrambe le recensioni e la risposta di approvazione sono salvate accanto a questa relazione", "Obie pierwsze odpowiedzi, zarówno opinie, jak i odpowiedzi zatwierdzające są zapisywane poza niniejszym sprawozdaniem.", "最初的答复、审查和批准的答复都保存在本报告之后", "回答は、審査と承認の返信の両方がこのレポートの横に保存されます。", "Оба первых ответа, оба обзора и ответ на одобрение сохраняются рядом с этим отчетом."],
  "File Lens’s own button presses in a scan are not timed, so the requests each press set off cannot be told apart; each press is listed with what appeared or where it led. Add a Playwright trace or timed HAR to tie steps to requests.": ["Bei Klicks des Scanners fehlen Zeitangaben. Für eine Zuordnung der Anfragen wird ein Playwright-Trace oder eine HAR-Datei mit Zeitangaben benötigt.", "Los clics del escáner no tienen marcas de tiempo. Añada una traza de Playwright o un HAR con tiempos para asociar las solicitudes.", "File Lens’s own button presses in a scan are not timed, so the requests each press set off cannot be told apart; each press is listed with what appeared or where it led. Add a Playwright trace or timed HAR to tie steps to requests.", "File Lens’s own button presses in a scan are not timed, so the requests each press set off cannot be told apart; each press is listed with what appeared or where it led. Add a Playwright trace or timed HAR to tie steps to requests.", "File Lens’s own button presses in a scan are not timed, so the requests each press set off cannot be told apart; each press is listed with what appeared or where it led. Add a Playwright trace or timed HAR to tie steps to requests.", "File Lens’s own button presses in a scan are not timed, so the requests each press set off cannot be told apart; each press is listed with what appeared or where it led. Add a Playwright trace or timed HAR to tie steps to requests.", "File Lens’s own button presses in a scan are not timed, so the requests each press set off cannot be told apart; each press is listed with what appeared or where it led. Add a Playwright trace or timed HAR to tie steps to requests.", "File Lens’s own button presses in a scan are not timed, so the requests each press set off cannot be told apart; each press is listed with what appeared or where it led. Add a Playwright trace or timed HAR to tie steps to requests.", "Собственные нажатия кнопок File Lens при сканировании не высчитываются по времени, поэтому запросы, которые запускается каждый нажим, не могут быть разделены; каждый нажатие указывается с тем, что появилось или куда оно привело. Добавьте след драматурга или временный HAR, чтобы привязать шаги к запросам."],
  "Requests within {n} s after the step": ["Anfragen bis {n} s nach dem Schritt", "Solicitudes hasta {n} s después del paso", "Solicitações até {n} s após a etapa", "Requêtes dans les {n} s après l’étape", "Richieste entro {n} s dal passaggio", "Żądania do {n} s po kroku", "步骤后 {n} 秒内的请求", "操作後 {n} 秒以内のリクエスト", "Запросы в течение {n} с после шага"],
  "Unlinked screenshots (missing address, page or time)": ["Nicht zugeordnete Bildschirmfotos (Adresse, Seite oder Zeit fehlt)", "Capturas sin vincular (falta dirección, página u hora)", "Capturas sem vínculo (falta endereço, página ou hora)", "Captures non associées (adresse, page ou heure manquante)", "Schermate non associate (manca indirizzo, pagina o ora)", "Niepowiązane zrzuty (brak adresu, strony lub czasu)", "未关联的截图（缺少地址、页面或时间）", "未関連のスクリーンショット（アドレス、ページ、時刻のいずれかが不明）", "Снимки без привязки (нет адреса, страницы или времени)"],
  "Style sheets without links or shared classes": ["Stylesheets ohne Verknüpfung oder gemeinsame Klassen", "Hojas de estilo sin enlaces ni clases comunes", "Folhas de estilo sem links nem classes compartilhadas", "Feuilles de style sans liens ni classes communes", "Fogli di stile senza collegamenti né classi comuni", "Arkusze stylów bez odnośników i wspólnych klas", "无链接或共同类的样式表", "リンクや共通クラスのないスタイルシート", "Таблицы стилей без ссылок и общих классов"]
};

export function reportWords(language: Language) {
  const word = (key: string) => {
    if (language === 'en' || !Object.hasOwn(captions, key)) return key;
    return captions[key][column[language]];
  };
  const count = (n: number, one: string, many = one + 's') => n + ' ' + word(n === 1 ? one : many);
  const note = (s: string) => {
    if (language === 'en') return s;
    const seconds = /^requests started from the step until ([0-9.]+) s after it$/.exec(s);
    if (seconds) return word('Requests within {n} s after the step').replace('{n}', seconds[1]);
    if (/^[0-9]+ screenshot\(s\) could not be tied/.test(s)) return word("Unlinked screenshots (missing address, page or time)") + ' · ' + s.split(' ')[0];
    if (/^[0-9]+ style sheet\(s\) are not linked/.test(s)) return word("Style sheets without links or shared classes") + ' · ' + s.split(' ')[0];
    return word(s);
  };
  return { word, count, note };
}
