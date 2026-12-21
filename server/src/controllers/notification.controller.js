import * as notificationService from '../services/notification.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getNotifications = asyncHandler(async (req, res) => {
  const { items, unreadCount, pagination } = await notificationService.listNotifications(
    req.user._id,
    req.query
  );
  res.status(200).json({ success: true, data: items, unreadCount, pagination });
});

export const postRead = asyncHandler(async (req, res) => {
  const data = await notificationService.markRead(req.user._id, req.params.id);
  res.status(200).json({ success: true, data });
});

export const postReadAll = asyncHandler(async (req, res) => {
  const data = await notificationService.markRead(req.user._id);
  res.status(200).json({ success: true, data });
});
