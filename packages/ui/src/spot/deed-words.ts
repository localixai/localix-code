/**
 * What a person says for each thing the window can do (`deeds.ts`), beside its button's own name: a plain
 * sentence, with "please" or "can you" and "this" or "the" around it or without. Only all that was said counts: "translate
 * this" is the button's, "translate this into French" says more than the button does and is the agent's. Pure.
 */
import { bare, polite } from '../voice/spoken-words.ts'
import type { DeedId } from './deeds.ts'
import { DEEDS } from './deeds.ts'

/** Without the words that only point at what is there. */
const AROUND = new Set('a an the this that these those it its my me for here now just'.split(' '))

/** What is said together, and what is written in two ways. */
const AS_ONE: readonly (readonly [RegExp, string])[] = [
  [/\b(what|where|how|when|which|that|it)'s\b/gu, '$1 is'],
  [/\b(summar|organ)ise\b/gu, '$1ize'],
]

const core = (text: string): string =>
  AS_ONE.reduce((said, [one, other]) => said.replace(one, other), polite(text))
    .split(' ')
    .filter((word) => !AROUND.has(word))
    .join(' ')

const WORDS: { readonly [D in DeedId]: string } = {
  fix: 'fix it|fix the text|fix the mistakes|fix my mistakes|fix the typos|fix the spelling|fix the grammar|correct it|correct the text|check the spelling|check the grammar|proofread it',
  translate:
    'translate the text|translate the message|translate the page|translate everything|what does it say in my language',
  shorten: 'make it shorter|make the text shorter|shorten the text|cut it down',
  longer: 'expand it|say more|add more detail|add detail',
  improve: 'make it better|improve the text|rewrite it|rephrase it|make it clearer|polish it',
  simpler: 'simplify it|use simple words|say it simply|make it easy to read',
  formal:
    'more formal|make it more formal|make it professional|make it polite|make it sound professional',
  friendly: 'more friendly|make it friendlier|make it more friendly|make it casual|make it warmer',
  bullets: 'make a list|turn it into a list|make bullet points|as bullet points|as a list',
  continue:
    'keep writing|go on writing|continue writing|write more|finish the sentence|finish the text',
  reply:
    'write a reply|write an answer|answer it|answer the message|reply to it|reply to the message|draft a reply|what should i answer',
  comment: 'write a comment|leave a comment|comment on it',
  draft: 'write it|write a draft|draft it|write something|write the first version',
  outline: 'make an outline|write an outline|make a plan of the text|plan the text',
  subject: 'write a subject|write the subject line|subject line',
  query: 'suggest a search|what should i search for|what to search for',
  fillField: 'fill it in|fill in the field|fill the field|what goes here|what should i write',
  fillForm: 'fill in the form|fill out the form|complete the form|fill everything in',
  setValue: 'set it|set the value|change the value',
  formula: 'write a formula|write the formula|make a formula',
  shellCommand: 'write the command|give me a command|what command do i need',
  addEvent:
    'add event|create an event|make an event|new event|add it to my calendar|put it in my calendar',
  way: 'plan the route|get directions|directions|how do i get there',
  setting: 'find the setting|where is the setting|change a setting|open a setting',
  checkForm: 'is the form right|check it before i send it|anything missing|what is missing',
  choose: 'help me choose|which one should i choose|which one should i pick|what should i choose',
  attach: 'find a file|which file goes here|find the right file',
  whatIf: 'what does the button do|what happens if i press it|what will it do|is it safe to press',
  openLink: 'what is behind the link|where does the link go|where does it lead|read the link',
  command: 'which command|what is the shortcut|find the shortcut|how do i do it',
  explain:
    'explain the text|what does it mean|what does that mean|tell me what it means|help me understand it',
  translateRead:
    'translate the text|translate the message|translate the page|translate everything|what does it say in my language',
  summarize:
    'summarize the page|summarize the article|summarize the chat|summarize the conversation|summary|give me a summary|sum it up|what is it about|the main points|key points|give me the key points|tldr',
  verify: 'check facts|fact check|fact check it|is it true|verify it',
  tasks:
    'list the tasks|what do i have to do|what do i need to do|find the to dos|action items|find action items',
  dates:
    'find the dates|what are the dates|what are the deadlines|find the deadlines|when is it due',
  questions: 'what should i ask|what to ask|give me questions|questions to ask',
  find: 'search here|find something|search the page',
  compare: 'compare them|which is better|which one is better|what is the difference',
  extract: 'make a table of it|put it in a table|turn it into a table|as a table',
  aboutFiles: 'summarize the files|what is in the files|what are the files',
  renameFiles: 'rename the files|rename them|suggest names|better names',
  sortFiles:
    'sort the files|sort them|organize the files|organize it|clean up the folder|tidy up the folder',
  analyse:
    'analyze|analyze it|analyze the numbers|analyze the data|what do the numbers say|what stands out',
  explainCode: 'explain the code|what does the code do|how does the code work|how does it work',
  fixCode:
    'find a bug|find bugs|fix the bug|fix the code|what is wrong|what is wrong with the code|debug it',
  testCode: 'write a test|write tests|add tests|write tests for the code',
  review:
    'review the change|review the changes|review the code|review the pull request|code review',
  explainError:
    'explain error|what went wrong|why did it fail|what is the error|what does the error mean',
  describe: 'describe the picture|describe the image|what is in the picture|what do you see',
  readPicture:
    'read the picture|read the text in the picture|copy the text from the picture|what does the picture say',
  latex: 'as latex|convert it to latex|turn it into latex',
  plan: 'plan my day|what is my day like|what do i have today|when am i free',
  dialog: 'what does it want|what is it asking me|what should i press|which button should i press',
  waits: 'how long will it take|how much is left|when will it be done|how much longer',
  look: 'what am i looking at|what is on the screen|what is on my screen',
  offer: 'what can you do|what can you do here|help me|help|what can i say',
  idea: 'save the idea|save it as an idea|keep the idea|remember the idea',
  ideas: 'go through my ideas|show my ideas|review the ideas|which idea is best',
}

const SAID = new Map(
  (Object.keys(WORDS) as DeedId[]).map(
    (id) => [id, new Set([DEEDS[id].label, ...WORDS[id].split('|')].map(core))] as const,
  ),
)

/** Which of those that can be done now was asked for, the nearest first; null, it is for the agent. `byName`: only by the
 *  button's own name. */
export function deedIn(text: string, offered: readonly DeedId[], byName = false): DeedId | null {
  const said = core(text)
  const isIt = (id: DeedId) =>
    byName ? bare(DEEDS[id].label) === polite(text) : SAID.get(id)?.has(said) === true
  return (said !== '' && offered.find(isIt)) || null
}
