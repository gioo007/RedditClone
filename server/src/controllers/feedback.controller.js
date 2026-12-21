import { createFeedbackEntry } from '../services/feedback.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const postFeedback = asyncHandler(async (req, res) => {
  const feedback = await createFeedbackEntry({
    category: req.body.category,
    subject: req.body.subject,
    message: req.body.message,
    pageUrl: req.body.pageUrl,
    contactEmail: req.body.contactEmail,
    userAgent: req.get('user-agent') || '',
    user: req.user || null,
  });

  return res.status(201).json({
    success: true,
    data: feedback,
  });
});
