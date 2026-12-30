/**
 * The deeds that change what the person is at: a text put in the place of theirs or behind it, or
 * something done in the app. None of them sends, pays or deletes.
 */
import type { Deed } from './deed.ts'
import { deed } from './deed.ts'

export const PUTS = {
  fix: deed(
    'Fix',
    'spot',
    'mends',
    'Put right the spelling, grammar and punctuation. Change nothing that is right.',
  ),
  translate: deed(
    'Translate',
    'spot',
    'instead',
    'Translate it as a native speaker would write it. Keep names, links, code and line breaks.',
  ),
  shorten: deed(
    'Shorten',
    'spot',
    'instead',
    'Say the same in about half the words. Lose no fact.',
  ),
  improve: deed(
    'Improve',
    'spot',
    'instead',
    'Make it clearer and easier to read, in the same voice and with the same facts.',
  ),
  longer: deed(
    'Make it longer',
    'window',
    'instead',
    'Say the same more fully, with what the window and the project tell. Invent no fact.',
  ),
  simpler: deed(
    'Make it simpler',
    'spot',
    'instead',
    'Say the same in short sentences and everyday words. Lose no fact.',
  ),
  formal: deed(
    'Make it formal',
    'spot',
    'instead',
    'Say the same as in a letter to someone the person does not know well: polite, plain and to the point.',
  ),
  friendly: deed(
    'Make it friendly',
    'spot',
    'instead',
    'Say the same warmly, as to someone the person knows well. Lose no fact.',
  ),
  bullets: deed(
    'Turn into a list',
    'spot',
    'instead',
    'Give the same as a short list, one point a line, in the order of its importance.',
  ),
  continue: deed(
    'Continue',
    'window',
    'after',
    'Go on from where it stops, by a sentence or two in the same voice.',
  ),
  reply: deed(
    'Reply',
    'window',
    'instead',
    'Write the one reply the person would most likely send here next, in the voice they write in here.',
  ),
  comment: deed(
    'Comment',
    'window',
    'instead',
    'Write the one comment worth leaving here: one point of its own, in the person’s voice, as short as the others.',
  ),
  draft: deed(
    'Draft',
    'window',
    'instead',
    'Write a first version of what belongs here, from what the window shows.',
  ),
  outline: deed(
    'Outline',
    'window',
    'instead',
    'Write the plan of this text as a short list of its parts.',
  ),
  subject: deed(
    'Subject',
    'window',
    'instead',
    'Write the subject line of this message, in at most eight words.',
  ),
  query: deed(
    'Suggest',
    'window',
    'instead',
    'Write the one search that would best find what the person seems to look for here.',
  ),
  fillField: deed(
    'Fill in',
    'window',
    'instead',
    'Work out what belongs in this field from its name, the window and the project. If it is not known, ask.',
  ),
  fillForm: deed(
    'Fill the form',
    'controls',
    'does',
    'Fill in the fields whose answers are known from the window, the project or the person’s words. Leave the others empty and name them. Do not send the form.',
  ),
  setValue: deed(
    'Set',
    'controls',
    'does',
    'Ask what it is to be set to unless the window or the person’s words say it, then set it.',
  ),
  formula: deed(
    'Formula',
    'window',
    'instead',
    'Write the formula this cell needs, by its headings and its neighbours.',
  ),
  shellCommand: deed(
    'Write a command',
    'spot',
    'instead',
    'Ask what it is to do, unless that was said, and write the one command for it. Do not run it.',
  ),
  addEvent: deed(
    'Add an event',
    'controls',
    'does',
    'Ask what and when, unless it was said, and fill in a new event. Do not send invitations.',
  ),
  way: deed(
    'Plan a route',
    'controls',
    'does',
    'Ask from where and to where, unless it was said, and set the route.',
  ),
  setting: deed(
    'Find a setting',
    'controls',
    'does',
    'Ask what the person wants to change, unless it was said, and open that place. Every change is shown to them first; make only the one they asked for.',
  ),
} as const satisfies Record<string, Deed>
