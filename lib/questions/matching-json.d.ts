export type MatchingQuestionData={headers:string[];rows:string[][];heading:string;before:string;after:string};
export function parseMatchingQuestion(input:unknown,format?:string):MatchingQuestionData|null;

export function parseInlineStimulusTable(stem:unknown,stimulus:unknown,format?:string):MatchingQuestionData|null;
