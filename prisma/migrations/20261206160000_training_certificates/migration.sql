-- Certificates uploaded for training outside the app.
ALTER TABLE "ExternalTraining" ADD COLUMN "certificateIds" UUID[] DEFAULT ARRAY[]::UUID[];
