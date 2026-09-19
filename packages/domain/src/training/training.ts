import { z } from "zod";

/**
 * Micro-training modules: short, focused, actionable refreshers shown after a weak decision
 * (reference §17). They are intentionally brief — a module is not a course.
 */
export const TrainingModuleSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  title: z.string().min(1),
  summary: z.string().min(1),
  durationMinutes: z.number().int().min(1).max(5),
  skills: z.array(z.string()).min(1),
  cues: z.array(z.string()).default([]),
  keyActions: z.array(z.string().min(1)).min(2).max(5),
  sections: z
    .array(z.object({ heading: z.string().min(1), body: z.string().min(1).max(600) }))
    .min(1)
    .max(4),
  checkYourself: z.object({ question: z.string().min(1), answer: z.string().min(1) }),
});

export type TrainingModule = z.infer<typeof TrainingModuleSchema>;
