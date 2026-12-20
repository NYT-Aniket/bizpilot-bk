import mongoose from 'mongoose';

const { Schema, model } = mongoose;

const workspaceSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true, versionKey: false });

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  tokenVersion: { type: Number, default: 0, select: false },
}, { timestamps: true, versionKey: false });
userSchema.index({ email: 1 }, { unique: true });

const activitySchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, required: true, index: true },
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['task'], required: true },
  title: { type: String, required: true, maxlength: 120 },
  description: { type: String, required: true, maxlength: 500 },
  status: { type: String, enum: ['requested'], default: 'requested' },
  idempotencyKey: { type: String, required: true, maxlength: 100 },
  payloadHash: { type: String, required: true, minlength: 64, maxlength: 64 },
  occurredAt: { type: Date, default: Date.now },
}, { versionKey: false });
activitySchema.index({ workspaceId: 1, occurredAt: -1 });
activitySchema.index({ workspaceId: 1, actorId: 1, idempotencyKey: 1 }, { unique: true });

export const Workspace = mongoose.models.Workspace || model('Workspace', workspaceSchema);
export const User = mongoose.models.User || model('User', userSchema);
export const Activity = mongoose.models.Activity || model('Activity', activitySchema);
