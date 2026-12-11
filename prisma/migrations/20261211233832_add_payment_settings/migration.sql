-- CreateTable
CREATE TABLE "PaymentSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "waveEnabled" BOOLEAN NOT NULL DEFAULT true,
    "orangeMoneyEnabled" BOOLEAN NOT NULL DEFAULT true,
    "cashOnDeliveryEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentSettings_pkey" PRIMARY KEY ("id")
);
