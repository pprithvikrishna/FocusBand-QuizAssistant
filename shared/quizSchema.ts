import { z } from 'zod';
export const QuizQuestionSchema = z.object({
  question: z.string().min(5),
  options: z.array(z.string().min(1)).min(2).max(4),
  correctAnswer: z.string().min(1),
  explanation: z.string().min(1),
  difficulty: z.enum(['Easy','Medium','Difficult'])
}).refine(q => q.options.includes(q.correctAnswer), {message:'Correct answer must match one of the options'});
export const QuizSchema = z.object({title:z.string().min(3),instructions:z.string(),questions:z.array(QuizQuestionSchema).min(1).max(30)});
export type Quiz = z.infer<typeof QuizSchema>;
export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;
