import type { PrismaClient } from "@prisma/client";
import type { PrivateStorage } from "../../core/supabase.js";
import { MediaRepository } from "../media/media.repository.js";
import { MediaService } from "../media/media.service.js";
import { RegistrationPhotoUpload } from "../media/registration-photo-upload.service.js";
import type { MeetingsService } from "./meetings.service.js";

type PhotoTarget = [
  actorId: string,
  organizationId: string,
  eventId: string,
  meetingId: string,
  attendeeId: string,
];

export class MeetingPhotosService {
  private media: MediaService;
  private photos: RegistrationPhotoUpload;
  constructor(
    private db: PrismaClient,
    private meetings: MeetingsService,
    storage: PrivateStorage,
  ) {
    this.media = new MediaService(new MediaRepository(db), storage);
    this.photos = new RegistrationPhotoUpload(db, storage, (file, crop) =>
      this.media.optimize(file, crop),
    );
  }
  async get(...target: PhotoTarget) {
    const { registration, auth } = await this.meetings.photoRegistration(
      this.db,
      ...target,
    );
    return this.media.registrationPhoto(
      registration.id,
      { organizationId: target[1] },
      auth,
    );
  }
  async upload(
    target: PhotoTarget,
    version: unknown,
    file: Express.Multer.File | undefined,
    crop: unknown,
  ) {
    const [actorId, organizationId, , meetingId, attendeeId] = target;
    return this.photos.upload(
      { actorId, organizationId, meetingId, attendeeId },
      (db) => this.meetings.photoRegistration(db, ...target, true),
      version,
      file,
      crop,
    );
  }
}
