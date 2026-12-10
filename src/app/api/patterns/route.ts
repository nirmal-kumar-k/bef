import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/infrastructure/database/client'
import { patterns, patternCoreBoxes, patternProducts } from '@/infrastructure/database/schema'
import { publishOnSuccess } from '@/infrastructure/realtime/route-wrapper'
import { dbErrorResponse } from '@/infrastructure/database/db-error'

export const dynamic = 'force-dynamic'

// ?lite=1 leaves out the photos. They are stored inline (base64) and were
// ~450 KB per pattern - 1.8 MB for 4 patterns - re-downloaded by Planning on
// every open and every live update although it never shows them. Screens that
// show or edit photos (the Patterns page) keep requesting the full list.
export async function GET(request: NextRequest) {
  try {
    const lite = request.nextUrl.searchParams.get('lite') === '1'
    const rows = lite
      ? await db.query.patterns.findMany({
          columns: { topImages: false, bottomImages: false, patternImages: false },
          with: { sharedCoreBoxes: { columns: { images: false } }, mappedProducts: true },
          orderBy: (patterns, { desc }) => [desc(patterns.createdAt)],
        })
      : await db.query.patterns.findMany({
          with: { sharedCoreBoxes: true, mappedProducts: true },
          orderBy: (patterns, { desc }) => [desc(patterns.createdAt)],
        })
    return NextResponse.json(rows)
  } catch (error) {
    console.error('GET /api/patterns error:', error)
    return NextResponse.json({ error: 'Failed to fetch patterns' }, { status: 500 })
  }
}

async function postHandler(request: NextRequest) {
  try {
    const body = await request.json()
    const { sharedCoreBoxes, mappedProducts, ...patternData } = body

    const safePatternData = {
      code: patternData.code,
      name: patternData.name,
      customer: patternData.customer,
      category: patternData.category,
      goodWeight: patternData.goodWeight != null ? String(patternData.goodWeight) : null,
      runnerRiserWeight: patternData.runnerRiserWeight != null ? String(patternData.runnerRiserWeight) : null,
      totalWeight: patternData.totalWeight != null ? String(patternData.totalWeight) : null,
      topMatchplate: patternData.topMatchplate,
      bottomMatchplate: patternData.bottomMatchplate,
      coreBoxes: patternData.coreBoxes,
      topOwner: patternData.topOwner,
      topImages: patternData.topImages,
      bottomOwner: patternData.bottomOwner,
      bottomImages: patternData.bottomImages,
      patternImages: patternData.patternImages,
      remarks: patternData.remarks,
    }

    const result = await db.transaction(async (tx) => {
      const [pattern] = await tx.insert(patterns).values(safePatternData).returning()

      const insertedCoreBoxes = sharedCoreBoxes?.length
        ? await tx.insert(patternCoreBoxes).values(
            sharedCoreBoxes.map((cb: any) => ({
              patternId: pattern.id,
              code: cb.code,
              owner: cb.owner,
              images: cb.images,
              typeOfCore: cb.typeOfCore,
              coreWeight: cb.coreWeight != null ? String(cb.coreWeight) : null,
            }))
          ).returning()
        : []

      const insertedProducts = mappedProducts?.length
        ? await tx.insert(patternProducts).values(
            mappedProducts.map((mp: any) => ({
              patternId: pattern.id,
              name: mp.name,
              cavities: mp.cavities,
              selectedCoreBoxes: mp.selectedCoreBoxes,
            }))
          ).returning()
        : []

      return { ...pattern, sharedCoreBoxes: insertedCoreBoxes, mappedProducts: insertedProducts }
    })

    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    console.error('POST /api/patterns error:', error)
    return dbErrorResponse(error, 'Failed to create pattern')
  }
}

// Tell other open screens about successful writes (see src/infrastructure/realtime).
export const POST = publishOnSuccess('master', 'patterns', 'create', postHandler)
