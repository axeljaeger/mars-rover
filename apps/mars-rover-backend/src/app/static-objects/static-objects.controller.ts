import { Body, Controller, Delete, Get, Param, Patch, Post, Res, Sse, type MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
import type { Observable } from 'rxjs';
import { z } from 'zod';

import { ApiCreatedResponse, ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import {
  CreateEdgeSchema,
  CreateNodeSchema,
  CreateStaticObjectsSchema,
  DriveToNodeSchema,
  IndexMapEntrySchema,
  ObjectIdSchema,
  RenameStaticObjectsSchema,
  StaticObjectsSchema,
  type CreateEdgeDto,
  type CreateNodeDto,
  type CreateStaticObjectsDto,
  type DriveToNodeDto,
  type IndexMapEntryDto,
  type RenameStaticObjectsDto,
  type StaticObjectsDto,
} from '@mars-rover/mars-rover-shared';
import { StaticObjectsService } from './static-objects.service';
import { SimulationService } from './simulation.service';

/**
 * Validation happens in the global `StandardSchemaValidationPipe` (see main.ts):
 * every `{ schema }` passed to a parameter decorator is a zod schema from
 * `@mars-rover/mars-rover-shared`, the same one the Angular forms use.
 *
 * Body schemas are picked up by @nestjs/swagger from the parameter decorator;
 * `@ApiOkResponse({ standardSchema })` documents the responses, so that the
 * OpenAPI document (and the generated client) gets named components.
 */
const IdParam = () => Param('id', { schema: ObjectIdSchema });

@Controller('static-objects')
export class StaticObjectsController {
  constructor(
    private readonly staticObjectsService: StaticObjectsService,
    private readonly simulationService: SimulationService,
  ) {}

  @Get()
  @ApiOkResponse({ description: 'Returns the list of static objects', standardSchema: z.array(StaticObjectsSchema) })
  getStaticObjects(): Promise<StaticObjectsDto[]> {
    return this.staticObjectsService.findAll();
  }

  @Post()
  @ApiCreatedResponse({ standardSchema: StaticObjectsSchema })
  createStaticObjects(
    @Body({ schema: CreateStaticObjectsSchema }) body: CreateStaticObjectsDto,
  ): Promise<StaticObjectsDto> {
    return this.staticObjectsService.create(body);
  }

  @Get(':id')
  @ApiOkResponse({ description: 'Returns a single static objects document by ID', standardSchema: StaticObjectsSchema })
  getStaticObject(@IdParam() id: string): Promise<StaticObjectsDto | null> {
    return this.staticObjectsService.find(id);
  }

  @Delete(':id')
  @ApiOkResponse({ standardSchema: StaticObjectsSchema })
  deleteStaticObjects(@IdParam() id: string): Promise<StaticObjectsDto> {
    return this.staticObjectsService.delete(id);
  }

  @Patch(':id/rename')
  @ApiOkResponse({ standardSchema: StaticObjectsSchema })
  renameStaticObjects(
    @IdParam() id: string,
    @Body({ schema: RenameStaticObjectsSchema }) body: RenameStaticObjectsDto,
  ): Promise<StaticObjectsDto> {
    return this.staticObjectsService.rename(id, body.name);
  }

  @Get(':id/map')
  @ApiProduces('model/gltf-binary')
  @ApiOkResponse({ description: 'Static objects map as GLB', schema: { type: 'string', format: 'binary' } })
  async getStaticObjectsMap(@IdParam() id: string, @Res() res: Response) {
    const { info, stream } = await this.staticObjectsService.getStaticObjectsMap(id);
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('Content-Disposition', `inline; filename="${info.filename}"`);
    stream.on('error', () => res.status(404).send('Not found'));
    stream.pipe(res);
  }

  @Get(':id/preview.svg')
  @ApiProduces('image/svg+xml')
  @ApiOkResponse({ description: 'Static objects preview as SVG', schema: { type: 'string', format: 'binary' } })
  async getStaticObjectsPreview(@IdParam() id: string, @Res() res: Response) {
    const { info, stream } = await this.staticObjectsService.getStaticObjectsPreview(id);
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Disposition', `inline; filename="${info.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    stream.on('error', () => res.status(404).send('Not found'));
    stream.pipe(res);
  }

  @Post(':id/node')
  @ApiOkResponse({ standardSchema: StaticObjectsSchema })
  addNode(
    @IdParam() id: string,
    @Body({ schema: CreateNodeSchema }) body: CreateNodeDto,
  ): Promise<StaticObjectsDto> {
    return this.staticObjectsService.addNode(id, body);
  }

  @Get(':id/node-index-map')
  @ApiOkResponse({ standardSchema: z.array(IndexMapEntrySchema) })
  getNodeIndexMap(@IdParam() id: string): Promise<IndexMapEntryDto[]> {
    return this.staticObjectsService.getNodeIndexMap(id);
  }

  @Delete(':id/node/:stableIndex')
  @ApiOkResponse({ standardSchema: StaticObjectsSchema })
  deleteNode(@IdParam() id: string, @Param('stableIndex') stableIndex: string): Promise<StaticObjectsDto> {
    return this.staticObjectsService.deleteNode(id, stableIndex);
  }

  @Post(':id/edge')
  @ApiOkResponse({ standardSchema: StaticObjectsSchema })
  addEdge(
    @IdParam() id: string,
    @Body({ schema: CreateEdgeSchema }) body: CreateEdgeDto,
  ): Promise<StaticObjectsDto> {
    return this.staticObjectsService.addEdge(id, body);
  }

  @Get(':id/edge-index-map')
  @ApiOkResponse({ standardSchema: z.array(IndexMapEntrySchema) })
  getEdgeIndexMap(@IdParam() id: string): Promise<IndexMapEntryDto[]> {
    return this.staticObjectsService.getEdgeIndexMap(id);
  }

  @Delete(':id/edge/:stableIndex')
  @ApiOkResponse({ standardSchema: StaticObjectsSchema })
  deleteEdge(@IdParam() id: string, @Param('stableIndex') stableIndex: string): Promise<StaticObjectsDto> {
    return this.staticObjectsService.deleteEdge(id, stableIndex);
  }

  @Post(':id/simulation/start')
  @ApiOkResponse({ standardSchema: StaticObjectsSchema })
  startSimulation(@IdParam() id: string): Promise<StaticObjectsDto> {
    return this.simulationService.startSimulation(id);
  }

  @Post(':id/simulation/stop')
  @ApiOkResponse({ standardSchema: StaticObjectsSchema })
  stopSimulation(@IdParam() id: string): Promise<StaticObjectsDto> {
    return this.simulationService.stopSimulation(id);
  }

  @Sse(':id/simulation/stream')
  streamSimulation(@IdParam() id: string): Observable<MessageEvent> {
    return this.simulationService.getStream(id);
  }

  @Post(':id/simulation/drive')
  @ApiOkResponse()
  driveToNode(
    @IdParam() id: string,
    @Body({ schema: DriveToNodeSchema }) body: DriveToNodeDto,
  ): Promise<void> {
    return this.simulationService.driveToNode(id, body.targetNodeId);
  }
}
