import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { StaticObjectsController } from './static-objects.controller';
import { StaticObjectsService } from './static-objects.service';
import { SimulationService } from './simulation/simulation.service';
import { StaticObjects, StaticObjectsSchema } from './schemas/static-objects.schema';

@Module({
  imports: [MongooseModule.forFeature([{ name: StaticObjects.name, schema: StaticObjectsSchema }])],
  controllers: [StaticObjectsController],
  providers: [StaticObjectsService, SimulationService],
})
export class StaticObjectsModule {}
