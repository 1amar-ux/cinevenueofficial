import React from "react";
import {
  Card,
  CardMedia,
  CardContent,
  Typography,
  Button
} from "@mui/material";
import { Link } from "react-router-dom";

interface Movie {
  _id: string | number;
  title: string;
  language: string;
  poster: string;
}

interface MovieCardProps {
  movie: Movie;
}

export default function MovieCard({ movie }: MovieCardProps) {
  return (
    <Card sx={{
      height: "100%",
      display: "flex",
      flexDirection: "column",
      "@media (hover: hover)": {
        "&:hover": { boxShadow: 4 },
        "&:hover .movie-card-title": { color: "var(--cv-gold)" },
      },
      "@media (hover: hover) and (prefers-reduced-motion: no-preference)": {
        transition: "box-shadow 300ms ease",
        "&:hover .movie-card-poster": { transform: "scale(1.04)" },
        "& .movie-card-poster": { transition: "transform 300ms ease" },
        "& .movie-card-title": { transition: "color 300ms ease" },
      },
    }}>
      <div className="overflow-hidden">
        <CardMedia
          className="movie-card-poster"
          component="img"
          height="350"
          image={movie.poster}
          alt={movie.title}
          sx={{ objectFit: "cover" }}
        />
      </div>
      <CardContent sx={{ flexGrow: 1 }}>
        <Typography className="movie-card-title" variant="h6" component="div" noWrap>
          {movie.title}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          {movie.language}
        </Typography>
        <Button
          variant="contained"
          component={Link}
          to={`/movie/${movie._id}`}
          fullWidth
          sx={{ backgroundColor: "#F84464", "&:hover": { backgroundColor: "#df3553" } }}
        >
          Book Now
        </Button>
      </CardContent>
    </Card>
  );
}
