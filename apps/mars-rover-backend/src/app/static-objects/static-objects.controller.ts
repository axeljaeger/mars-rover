import { Body, Controller, Delete, Get, Param, Patch, Post, Res, Sse, MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
import { Observable } from 'rxjs';

import { ApiCreatedResponse, ApiOkResponse, ApiProduces, ApiBody } from '@nestjs/swagger';
import { StaticObjectsService } from './static-objects.service';
import { SimulationService } from './simulation.service';
import { CreateStaticObjectsDto } from './dto/create-static-objects.dto';
import { StaticObjectsDto } from './dto/static-objects.dto';
import { RenameStaticObjectsDto } from './dto/rename-static-objects.dto';
import { CreateNodeDto } from './dto/create-node.dto';
import { CreateEdgeDto } from './dto/create-edge.dto';
import { NodeIndexMapDto } from './dto/node-index-map.dto';
import { EdgeIndexMapDto } from './dto/edge-index-map.dto';
import { DriveToNodeDto } from './dto/drive-to-node.dto';

@Controller('static-objects')
export class StaticObjectsController {
  constructor(
    private readonly staticObjectsService: StaticObjectsService,
    private readonly simulationService: SimulationService,
  ) {}

  @ApiOkResponse({
    description: 'Returns the list of static objects',
    type: [StaticObjectsDto],
  })
  @Get()
  async getStaticObjects(): Promise<StaticObjectsDto[]> {
    return this.staticObjectsService.findAll();
  }

  @Post()
  @ApiCreatedResponse({ type: StaticObjectsDto })
  @ApiBody({ type: CreateStaticObjectsDto })
  async createStaticObjects(@Body() createStaticObjectsDto: CreateStaticObjectsDto): Promise<StaticObjectsDto> {
    return this.staticObjectsService.create(createStaticObjectsDto);
  }

  @Delete(':id')
  @ApiOkResponse({ type: StaticObjectsDto })
  async deleteStaticObjects(@Param('id') id: string): Promise<StaticObjectsDto> {
    return this.staticObjectsService.delete(id);
  }

  @Patch(':id/rename')
  @ApiOkResponse({ type: StaticObjectsDto })
  @ApiBody({ type: RenameStaticObjectsDto })
  async renameStaticObjects(
    @Param('id') id: string,
    @Body() body: RenameStaticObjectsDto,
  ): Promise<StaticObjectsDto> {
    return this.staticObjectsService.rename(id, body.name);
  }

  @ApiOkResponse({
    description: 'Returns a single static objects document by ID',
    type: StaticObjectsDto,
  })
  @Get(':id')
  getStaticObject(@Param('id') id: string) {
    return this.staticObjectsService.find(id);
  }

  @Get(':id/map')
  @ApiProduces('model/gltf-binary')
  @ApiOkResponse({
    description: 'Static objects map as GLB',
    schema: {
      type: 'string',
      format: 'binary',
    },
  })
  async getStaticObjectsMap(@Param('id') id: string, @Res() res: Response) {
    const { info, stream } = await this.staticObjectsService.getStaticObjectsMap(id);
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('Content-Disposition', `inline; filename="${info.filename}"`);
    stream.on('error', () => res.status(404).send('Not found'));
    stream.pipe(res);
  }

  @Get(':id/preview.svg')
  @ApiProduces('image/svg+xml')
  @ApiOkResponse({
    description: 'Static objects preview as SVG',
    schema: {
      type: 'string',
      format: 'binary',
    },
  })
  async getStaticObjectsPreview(@Param('id') id: string, @Res() res: Response) {
    const { info, stream } = await this.staticObjectsService.getStaticObjectsPreview(id);
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Disposition', `inline; filename="${info.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    stream.on('error', () => res.status(404).send('Not found'));
    stream.pipe(res);
  }

  @Post(':id/node')
  @ApiOkResponse({ type: StaticObjectsDto })
  @ApiBody({ type: CreateNodeDto })
  async addNode(@Param('id') id: string, @Body() body: CreateNodeDto): Promise<StaticObjectsDto> {
    return this.staticObjectsService.addNode(id, body);
  }

  @Get(':id/node-index-map')
  @ApiOkResponse({ type: [NodeIndexMapDto] })
  async getNodeIndexMap(@Param('id') id: string): Promise<NodeIndexMapDto[]> {
    return this.staticObjectsService.getNodeIndexMap(id);
  }

  @Delete(':id/node/:stableIndex')
  @ApiOkResponse({ type: StaticObjectsDto })
  async deleteNode(
    @Param('id') id: string,
    @Param('stableIndex') stableIndex: string,
  ): Promise<StaticObjectsDto> {
    return this.staticObjectsService.deleteNode(id, stableIndex);
  }

  @Post(':id/edge')
  @ApiOkResponse({ type: StaticObjectsDto })
  @ApiBody({ type: CreateEdgeDto })
  async addEdge(@Param('id') id: string, @Body() body: CreateEdgeDto): Promise<StaticObjectsDto> {
    return this.staticObjectsService.addEdge(id, body);
  }

  @Get(':id/edge-index-map')
  @ApiOkResponse({ type: [EdgeIndexMapDto] })
  async getEdgeIndexMap(@Param('id') id: string): Promise<EdgeIndexMapDto[]> {
    return this.staticObjectsService.getEdgeIndexMap(id);
  }

  @Delete(':id/edge/:stableIndex')
  @ApiOkResponse({ type: StaticObjectsDto })
  async deleteEdge(
    @Param('id') id: string,
    @Param('stableIndex') stableIndex: string,
  ): Promise<StaticObjectsDto> {
    return this.staticObjectsService.deleteEdge(id, stableIndex);
  }

  @Post(':id/simulation/start')
  @ApiOkResponse({ type: StaticObjectsDto })
  async startSimulation(@Param('id') id: string): Promise<StaticObjectsDto> {
    return this.simulationService.startSimulation(id);
  }

  @Post(':id/simulation/stop')
  @ApiOkResponse({ type: StaticObjectsDto })
  async stopSimulation(@Param('id') id: string): Promise<StaticObjectsDto> {
    return this.simulationService.stopSimulation(id);
  }

  @Sse(':id/simulation/stream')
  streamSimulation(@Param('id') id: string): Observable<MessageEvent> {
    return this.simulationService.getStream(id);
  }

  @Post(':id/simulation/drive')
  @ApiOkResponse()
  @ApiBody({ type: DriveToNodeDto })
  async driveToNode(
    @Param('id') id: string,
    @Body() body: DriveToNodeDto,
  ): Promise<void> {
    return this.simulationService.driveToNode(id, body.targetNodeId);
  }
}
