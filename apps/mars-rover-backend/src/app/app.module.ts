import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { HttpAccessInterceptor } from './logging/http-access.interceptor';
import { MongooseModule } from '@nestjs/mongoose';
import { StaticObjectsModule } from './static-objects/static-objects.module';

const mongoUrl = process.env.MONGO_URL ?? 'mongodb://localhost:27017/mars-rover';

@Module({
  imports: [MongooseModule.forRoot(mongoUrl), StaticObjectsModule],
  controllers: [AppController],
  providers: [AppService,
    { provide: APP_INTERCEPTOR, useClass: HttpAccessInterceptor },
    
  ],
})
export class AppModule {}
