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

const captions: Record<string, [string, string]> = {
  "Investigation": ["Untersuchung", "Investigación"],
  "Report written by File Lens": ["Bericht erstellt mit File Lens", "Informe generado por File Lens"],
  "Path": ["Pfad", "Ruta"],
  "Size": ["Größe", "Tamaño"],
  "What it is": ["Beschreibung", "Descripción"],
  "Brief": ["Auftrag", "Objetivo del análisis"],
  "No brief written.": ["Kein Auftrag erfasst.", "No se ha definido el objetivo."],
  "Findings": ["Ergebnisse", "Hallazgos"],
  "No findings recorded.": ["Keine Ergebnisse erfasst.", "No hay hallazgos registrados."],
  "evidence": ["Beleg", "evidencia"],
  "source": ["Quelle", "origen"],
  "not in this report": ["nicht in diesem Bericht", "fuera de este informe"],
  "Open questions": ["Offene Fragen", "Preguntas pendientes"],
  "None.": ["Keine.", "Ninguna."],
  "would be settled by": ["zu klären durch", "se resolvería con"],
  "Answered questions": ["Beantwortete Fragen", "Preguntas respondidas"],
  "Ideas tested": ["Geprüfte Hypothesen", "Hipótesis probadas"],
  "prediction": ["Vorhersage", "predicción"],
  "for": ["dafür", "a favor"],
  "against": ["dagegen", "en contra"],
  "Plan": ["Plan", "Plan"],
  "Handoff": ["Übergabe", "Entrega"],
  "Evidence": ["Belege", "Evidencias"],
  "Observation": ["Beobachtung", "Observación"],
  "Source": ["Quelle", "Origen"],
  "Operation": ["Vorgang", "Operación"],

  "screen": ["Bildschirm", "pantalla"],
  "screens": ["Bildschirme", "pantallas"],
  "step": ["Schritt", "paso"],
  "steps": ["Schritte", "pasos"],
  "recorded step": ["aufgezeichneter Schritt", "paso registrado"],
  "recorded steps": ["aufgezeichnete Schritte", "pasos registrados"],
  "request": ["Anfrage", "solicitud"],
  "requests": ["Anfragen", "solicitudes"],
  "host": ["Host", "servidor"],
  "hosts": ["Hosts", "servidores"],
  "back-end call": ["Backend-Aufruf", "llamada al servidor"],
  "back-end calls": ["Backend-Aufrufe", "llamadas al servidor"],
  "screenshot": ["Bildschirmfoto", "captura"],
  "screenshots": ["Bildschirmfotos", "capturas"],
  "CSS file": ["CSS-Datei", "archivo CSS"],
  "CSS files": ["CSS-Dateien", "archivos CSS"],
  "rule": ["Regel", "regla"],
  "rules": ["Regeln", "reglas"],
  "colour": ["Farbe", "color"],
  "colours": ["Farben", "colores"],
  "screen-size rule": ["Bildschirmregel", "regla de tamaño de pantalla"],
  "screen-size rules": ["Bildschirmregeln", "reglas de tamaño de pantalla"],
  "styled class": ["formatierte Klasse", "clase con estilo"],
  "styled classes": ["formatierte Klassen", "clases con estilo"],
  "characters": ["Zeichen", "caracteres"],
  "character": ["Zeichen", "carácter"],
  "Opened": ["Geöffnet", "Abrió"],
  "Pressed": ["Angeklickt", "Pulsó"],
  "Typed into": ["Eingabe in", "Escribió en"],
  "Pressed the key": ["Taste gedrückt", "Pulsó la tecla"],
  "Scrolled": ["Gescrollt", "Se desplazó"],
  "Sent the form": ["Formular gesendet", "Envió el formulario"],
  "Pointed at": ["Mauszeiger auf", "Apuntó a"],
  "Did": ["Aktion", "Acción"],
  "appeared": ["erschienen", "apareció"],
  "Application report": ["Anwendungsbericht", "Informe de aplicación"],
  "to": ["an", "a"],
  "and": ["und", "y"],
  "What could not be tied together": ["Fehlende Zuordnungen", "Elementos sin vincular"],
  "Screens": ["Bildschirme", "Pantallas"],
  "Address": ["Adresse", "Dirección"],
  "From": ["Quelle", "Origen"],
  "Headings": ["Überschriften", "Encabezados"],
  "Buttons": ["Schaltflächen", "Botones"],
  "Form": ["Formular", "Formulario"],
  "sent as": ["gesendet als", "enviado como"],
  "not seen being sent": ["kein Versand beobachtet", "no se observó el envío"],
  "Style sheet": ["Stylesheet", "Hoja de estilos"],
  "matched by shared classes": ["über gemeinsame Klassen zugeordnet", "vinculada por clases compartidas"],
  "fonts": ["Schriftarten", "fuentes"],
  "Classes": ["Klassen", "Clases"],
  "used on this screen": ["hier verwendet und formatiert", "usadas aquí con estilo"],
  "not used here": ["hier nicht verwendet", "sin usar aquí"],
  "Loads": ["Lädt", "Carga"],
  "from": ["von", "de"],
  "Back-end calls": ["Backend-Aufrufe", "Llamadas al servidor"],
  "more": ["weitere", "más"],
  "Screenshots": ["Bildschirmfotos", "Capturas"],
  "Recorded steps here": ["Aufgezeichnete Schritte", "Pasos registrados aquí"],
  "What the user did": ["Benutzeraktionen", "Acciones del usuario"],
  "on": ["auf", "en"],
  "Set off": ["Ausgelöst", "Generó"],
  "Screenshot after it": ["Bildschirmfoto danach", "Captura posterior"],
  "Call": ["Aufruf", "Llamada"],
  "Times": ["Anzahl", "Veces"],
  "Steps": ["Schritte", "Pasos"],
  "Hosts": ["Hosts", "Servidores"],
  "external": ["extern", "externo"],
  "order only (this recording has no times)": ["nur Reihenfolge ohne Zeitangaben", "solo orden, sin marcas de tiempo"],
  "the page load the recording says it led to": ["laut Aufzeichnung geladene Seite", "carga de página indicada en la grabación"],
  "requests started from the step until the next step": ["Anfragen bis zum nächsten Schritt", "solicitudes hasta el paso siguiente"],
  "No network recording was given, so screens show no requests and steps show no calls.": ["Keine Netzwerkaufzeichnung vorhanden. Anfragen und Aufrufe fehlen.", "Sin registro de red, las pantallas no muestran solicitudes ni los pasos muestran llamadas."],
  "The recorded steps have no times, so the calls each step made cannot be told apart; only navigation is tied to its page load.": ["Den Schritten fehlen Zeitangaben. Nur Seitenwechsel lassen sich zuordnen.", "Los pasos no tienen marcas de tiempo. Solo se puede vincular la navegación a la carga de página."],
  "The network recording has no times, so steps could not be tied to requests.": ["Ohne Zeitangaben in der Netzwerkaufzeichnung lassen sich Schritte keinen Anfragen zuordnen.", "El registro de red no tiene marcas de tiempo para vincular pasos con solicitudes."],
  "Target": ["Ziel", "Objetivo"],
  "Question": ["Frage", "Pregunta"],
  "Analysts": ["Analysten", "Analistas"],
  "Date": ["Datum", "Fecha"],
  "Joint Analysis": ["Gemeinsame Analyse", "Análisis conjunto"],
  "Both analysts approved this report.": ["Beide Analysten haben diesem Bericht zugestimmt.", "Ambos analistas aprobaron este informe."],
  "did not approve this report.": ["hat diesem Bericht nicht zugestimmt.", "no aprobó este informe."],
  "Its objections are listed at the end.": ["Die Einwände stehen am Ende.", "Las objeciones figuran al final."],
  "Objections from": ["Einwände von", "Objeciones de"],
  "Agreement between two AIs is not proof. Check each finding against the evidence it cites.": ["Übereinstimmung zweier KI-Systeme ist kein Beweis. Prüfen Sie die Belege für jedes Ergebnis.", "Que dos sistemas de IA coincidan no demuestra que tengan razón. Compruebe cada conclusión con las evidencias citadas."],
  "Both first answers, both reviews and the approval reply are saved beside this report": ["Beide Erstantworten, beide Prüfungen und die Entscheidung stehen neben diesem Bericht", "Las dos respuestas iniciales, las dos revisiones y la decisión se guardan junto al informe"],
  "File Lens’s own button presses in a scan are not timed, so the requests each press set off cannot be told apart; each press is listed with what appeared or where it led. Add a Playwright trace or timed HAR to tie steps to requests.": ["Bei Klicks des Scanners fehlen Zeitangaben. Für eine Zuordnung der Anfragen wird ein Playwright-Trace oder eine HAR-Datei mit Zeitangaben benötigt.", "Los clics del escáner no tienen marcas de tiempo. Añada una traza de Playwright o un HAR con tiempos para asociar las solicitudes."]
};

export function reportWords(language: Language) {
  const word = (key: string) => {
    if (language === 'en' || !Object.hasOwn(captions, key)) return key;
    return captions[key][language === 'de' ? 0 : 1];
  };
  const count = (n: number, one: string, many = one + 's') => n + ' ' + word(n === 1 ? one : many);
  const note = (s: string) => {
    if (language === 'en') return s;
    const seconds = /^requests started from the step until ([0-9.]+) s after it$/.exec(s);
    if (seconds) return language === 'de' ? 'Anfragen bis ' + seconds[1] + ' s nach dem Schritt' : 'solicitudes hasta ' + seconds[1] + ' s después del paso';
    if (/^[0-9]+ screenshot\(s\) could not be tied/.test(s)) return s.split(' ')[0] + (language === 'de' ? ' Bildschirmfotos ohne Zuordnung (Adresse, Seitenzahl oder Zeit fehlt).' : ' capturas sin vincular (falta dirección, página u hora).');
    if (/^[0-9]+ style sheet\(s\) are not linked/.test(s)) return s.split(' ')[0] + (language === 'de' ? ' Stylesheets ohne Verknüpfung oder gemeinsame Klassen mit dem HTML.' : ' hojas de estilo sin enlaces ni clases comunes con el HTML.');
    return word(s);
  };
  return { word, count, note };
}
