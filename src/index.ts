import { ApolloServer } from "apollo-server";
import { connectToMongoDB } from "./db/mongo";
import { typeDefs } from "./graphql/schema";
import { resolvers } from "./graphql/resolvers";
import { getUserFromToken } from "./auth";

const start = async () => {
  await connectToMongoDB();

  const server = new ApolloServer({
    typeDefs,
    resolvers,
    context: async ({ req }) => {
      const token = (req.headers.authorization as string) || "";
      const user = token ? await getUserFromToken(token) : null;
      return { user };
    },
  });

  await server.listen({ port: 4000 });
  console.log("GQL conectada");
};

start().catch((err) => console.error(err));
