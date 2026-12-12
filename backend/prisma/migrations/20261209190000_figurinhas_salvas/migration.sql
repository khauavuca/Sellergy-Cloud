-- CreateTable
CREATE TABLE "figurinhas_salvas" (
    "id" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "midiaChave" TEXT NOT NULL,
    "midiaMime" TEXT NOT NULL,
    "animada" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "figurinhas_salvas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "figurinhas_salvas_clienteId_midiaChave_key" ON "figurinhas_salvas"("clienteId", "midiaChave");

-- CreateIndex
CREATE INDEX "figurinhas_salvas_clienteId_criadoEm_idx" ON "figurinhas_salvas"("clienteId", "criadoEm");
