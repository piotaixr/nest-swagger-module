import {
  DynamicModule,
  flatten,
  Injectable,
  InjectionToken,
  Type,
} from '@nestjs/common';
import { ApplicationConfig, ModulesContainer } from '@nestjs/core';
import { Module } from '@nestjs/core/injector/module';
import { GLOBAL_MODULE_METADATA, MODULE_PATH } from '@nestjs/common/constants';
import { InstanceWrapper } from '@nestjs/core/injector/instance-wrapper';
import { SwaggerTransformer } from '@nestjs/swagger/dist/swagger-transformer';
import { SwaggerExplorer } from '@nestjs/swagger/dist/swagger-explorer';
import { SchemaObjectFactory } from '@nestjs/swagger/dist/services/schema-object-factory';
import type {
  OpenAPIObject,
  OperationIdFactory,
  SwaggerDocumentOptions,
} from '@nestjs/swagger';
import { stripLastSlash } from '@nestjs/swagger/dist/utils/strip-last-slash.util';
import { ModuleRoute } from '@nestjs/swagger/dist/interfaces/module-route.interface';
import {
  ReferenceObject,
  SchemaObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { isEmpty } from '@nestjs/common/utils/shared.utils';

@Injectable()
export class InjectableSwaggerScanner {
  constructor(
    private readonly applicationConfig: ApplicationConfig,
    private readonly modulesContainer: ModulesContainer,
    private readonly swaggerExplorer: SwaggerExplorer,
    private readonly schemaObjectFactory: SchemaObjectFactory,
    private readonly transformer: SwaggerTransformer,
  ) {}

  public isGlobalModule(
    metatype: Type<any>,
    dynamicMetadata?: Partial<DynamicModule>,
  ): boolean {
    if (dynamicMetadata && dynamicMetadata.global) {
      return true;
    } else {
      return !!Reflect.getMetadata(GLOBAL_MODULE_METADATA, metatype);
    }
  }

  public scanApplication(
    options: SwaggerDocumentOptions,
  ): Omit<OpenAPIObject, 'openapi' | 'info'> {
    const {
      deepScanRoutes,
      include: includedModules = [],
      extraModels = [],
      ignoreGlobalPrefix = false,
      operationIdFactory,
      linkNameFactory,
      autoTagControllers = true,
    } = options;

    const internalConfigRef = this.applicationConfig;

    const modules: Module[] = this.getModules(
      this.modulesContainer,
      includedModules,
    );
    const globalPrefix = !ignoreGlobalPrefix
      ? stripLastSlash(this.applicationConfig.getGlobalPrefix())
      : '';

    const denormalizedPaths = modules.map(
      ({ controllers, metatype, imports }) => {
        let result: ModuleRoute[] = [];

        if (deepScanRoutes) {
          // Only load submodules routes if explicitly enabled
          const isGlobal = (module: Type<any>) => !this.isGlobalModule(module);

          Array.from(imports.values())
            .filter(isGlobal as any)
            .forEach(({ metatype, controllers }) => {
              const modulePath = this.getModulePathMetadata(metatype);
              result = result.concat(
                this.scanModuleControllers(controllers, internalConfigRef, {
                  modulePath,
                  globalPrefix,
                  operationIdFactory,
                  linkNameFactory,
                  autoTagControllers,
                }),
              );
            });
        }
        const modulePath = this.getModulePathMetadata(metatype);
        return result.concat(
          this.scanModuleControllers(controllers, internalConfigRef, {
            modulePath,
            globalPrefix,
            operationIdFactory,
            linkNameFactory,
            autoTagControllers,
          }),
        );
      },
    );

    const schemas = this.swaggerExplorer.getSchemas();
    this.addExtraModels(schemas, extraModels);

    return {
      ...this.transformer.normalizePaths(flatten(denormalizedPaths)),
      components: {
        schemas: schemas as Record<string, SchemaObject | ReferenceObject>,
      },
    };
  }

  public scanModuleControllers(
    controller: Map<InjectionToken, InstanceWrapper>,
    applicationConfig: ApplicationConfig,
    options: {
      modulePath: string | undefined;
      globalPrefix: string | undefined;
      operationIdFactory?: OperationIdFactory;
      linkNameFactory?: (
        controllerKey: string,
        methodKey: string,
        fieldKey: string,
      ) => string;
      autoTagControllers?: boolean;
    },
  ): ModuleRoute[] {
    const denormalizedArray = [...controller.values()].map((ctrl) =>
      this.swaggerExplorer.exploreController(ctrl, applicationConfig, options),
    );
    return flatten(denormalizedArray) as any;
  }

  public getModules(
    modulesContainer: Map<string, Module>,
    include: Function[],
  ): Module[] {
    if (!include || isEmpty(include)) {
      return [...modulesContainer.values()];
    }
    return [...modulesContainer.values()].filter(({ metatype }) =>
      include.some((item) => item === metatype),
    );
  }

  public addExtraModels(
    schemas: Record<string, SchemaObject>,
    extraModels: Function[],
  ) {
    extraModels.forEach((item) => {
      this.schemaObjectFactory.exploreModelSchema(item, schemas);
    });
  }

  private getModulePathMetadata(metatype: Type<unknown>): string | undefined {
    const modulePath = Reflect.getMetadata(
      MODULE_PATH + this.modulesContainer.applicationId,
      metatype,
    );
    return modulePath ?? Reflect.getMetadata(MODULE_PATH, metatype);
  }
}
